import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import Icon from "./Icon";
import { createRecognition, isSpeechSupported, matchLine, setRecitationActive } from "../lib/recitation";
import { openPdf, renderPdfPage } from "../lib/pdfPage";

const STATUS_LABEL = {
  idle: "Not started",
  listening: "Listening",
  matched: "Following",
  wrong_line: "Wrong line",
  paused: "Paused",
};

function PageViewer({ page, heardIndex, expectedIndex, wrong }) {
  if (!page) return null;
  return (
    <div className="quran-viewer">
      <img src={page.image_data} alt={`Quran page ${page.page_no}`} />
      {page.lines.map((line) => {
        const isHeard = line.i === heardIndex;
        const isExpected = line.i === expectedIndex;
        return (
          <span
            key={line.i}
            className={`quran-line${isHeard ? (wrong ? " wrong" : " heard") : ""}${
              isExpected && !isHeard ? " expected" : ""
            }`}
            style={{
              left: `${line.x * 100}%`,
              top: `${line.y * 100}%`,
              width: `${line.w * 100}%`,
              height: `${line.h * 100}%`,
            }}
            title={line.text}
          />
        );
      })}
    </div>
  );
}

export default function RecitationPanel({ classId, user, isManager }) {
  const [pages, setPages] = useState([]);
  const [activePageNo, setActivePageNo] = useState(null);
  const [pageData, setPageData] = useState(null);
  const [live, setLive] = useState(null);
  const [events, setEvents] = useState([]);
  const [open, setOpen] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loadingPages, setLoadingPages] = useState(true);

  // Student recognition state
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [heardIndex, setHeardIndex] = useState(null);
  const [expectedIndex, setExpectedIndex] = useState(0);
  const [wrong, setWrong] = useState(false);
  const recognitionRef = useRef(null);
  const listeningRef = useRef(false);
  const restartTimerRef = useRef(null);
  const expectedRef = useRef(0);
  const heardRef = useRef(null);
  const lastWrongRef = useRef(null);
  const lastPostRef = useRef(0);

  const isStudent = user.role === "student";

  async function loadPages() {
    const d = await api(`/recitation/classes/${classId}/pages`);
    setPages(d.pages || []);
    return d.pages || [];
  }

  async function loadLive() {
    const d = await api(`/recitation/classes/${classId}/live`);
    setLive(d.state || null);
    setEvents(d.events || []);
    return d.state || null;
  }

  useEffect(() => {
    let cancelled = false;
    loadPages()
      .then((list) => {
        if (cancelled) return;
        if (list.length && !activePageNo) setActivePageNo(list[0].page_no);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoadingPages(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId]);

  useEffect(() => {
    let cancelled = false;
    const tick = () =>
      loadLive()
        .then((state) => {
          if (cancelled || !state?.page_no) return;
          if (state.updated_by !== user.id) {
            setActivePageNo((current) => current || state.page_no);
          }
        })
        .catch(() => {});
    tick();
    const timer = setInterval(tick, open ? 2000 : 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, open, user.id]);

  useEffect(() => {
    if (!activePageNo) return undefined;
    let cancelled = false;
    api(`/recitation/classes/${classId}/pages/${activePageNo}`)
      .then((d) => {
        if (!cancelled) setPageData(d.page);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [classId, activePageNo]);

  // Follow the shared state on the teacher side.
  useEffect(() => {
    if (isStudent || !live) return;
    if (live.page_no) setActivePageNo(live.page_no);
  }, [isStudent, live]);

  useEffect(() => {
    return () => {
      listeningRef.current = false;
      setRecitationActive(false);
      clearTimeout(restartTimerRef.current);
      try {
        recognitionRef.current?.abort();
      } catch {
        // already stopped
      }
    };
  }, []);

  async function postState(payload) {
    try {
      const d = await api(`/recitation/classes/${classId}/live`, { method: "POST", body: payload });
      setLive(d.state || null);
      return d.state;
    } catch {
      return null;
    }
  }

  function applyMatch(text, lines) {
    const match = matchLine(text, lines);
    if (!match) return;
    const heard = match.index;
    const expected = expectedRef.current;

    let nextStatus = "matched";
    if (heard !== expected && heard !== expected - 1) nextStatus = "wrong_line";

    if (heard === expected) {
      expectedRef.current = Math.min(lines.length, expected + 1);
    }

    const changed = heardRef.current !== heard;
    heardRef.current = heard;
    setHeardIndex(heard);
    setExpectedIndex(expectedRef.current);
    setWrong(nextStatus === "wrong_line");

    const now = Date.now();
    const shouldReportWrong = nextStatus === "wrong_line" && lastWrongRef.current !== heard;
    if (!changed && !shouldReportWrong && now - lastPostRef.current < 1500) return;
    lastPostRef.current = now;

    if (nextStatus === "wrong_line") lastWrongRef.current = heard;
    postState({
      page_no: activePageNo,
      line_index: heard,
      expected_index: expectedRef.current,
      status: nextStatus,
      transcript: text.slice(-1900),
      heard_text: text.slice(-250),
      kind: nextStatus === "wrong_line" ? "wrong_line" : "matched",
    });
  }

  function startListening() {
    setError("");
    setNotice("");
    if (!isSpeechSupported()) {
      setError("Live recitation needs Chrome or Edge. This browser does not support speech recognition.");
      return;
    }
    if (!pageData?.lines?.length) {
      setError("Open an attached Quran page before starting.");
      return;
    }
    if (listeningRef.current) return;

    const recognition = createRecognition();
    if (!recognition) return;
    recognitionRef.current = recognition;

    const resumeFrom = live?.page_no === activePageNo && Number.isInteger(live?.expected_index)
      ? live.expected_index
      : 0;
    expectedRef.current = Math.min(pageData.lines.length, resumeFrom);
    heardRef.current = null;
    lastWrongRef.current = null;
    setHeardIndex(null);
    setExpectedIndex(expectedRef.current);
    setWrong(false);
    setTranscript("");
    setListening(true);
    listeningRef.current = true;
    setNotice("Listening. Recite clearly, and use headphones so the mic hears only your voice.");
    postState({
      page_no: activePageNo,
      line_index: null,
      expected_index: expectedRef.current,
      status: "listening",
      transcript: "",
    });

    recognition.onresult = (event) => {
      let text = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) text += `${result[0].transcript} `;
      }
      for (let i = event.results.length - 1; i >= 0; i -= 1) {
        if (!event.results[i].isFinal) {
          text += event.results[i][0].transcript;
          break;
        }
      }
      text = text.replace(/\s+/g, " ").trim();
      if (!text) return;
      setTranscript(text);
      applyMatch(text, pageData.lines);
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech" || event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        listeningRef.current = false;
        setListening(false);
        setRecitationActive(false);
        setError("Microphone permission was blocked. Allow the microphone and try again.");
      } else if (event.error === "network") {
        setError("Speech recognition lost the network connection. Check your internet and try again.");
      }
    };

    recognition.onend = () => {
      if (!listeningRef.current) return;
      restartTimerRef.current = setTimeout(() => {
        if (!listeningRef.current) return;
        try {
          recognition.start();
        } catch {
          // start() throws if already running; ignore
        }
      }, 300);
    };

    try {
      setRecitationActive(true);
      recognition.start();
    } catch {
      setRecitationActive(false);
      setError("Could not start the microphone. Close other apps using it and try again.");
      listeningRef.current = false;
      setListening(false);
    }
  }

  function stopListening() {
    listeningRef.current = false;
    setRecitationActive(false);
    clearTimeout(restartTimerRef.current);
    setListening(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // already stopped
    }
    setNotice("Stopped. The last highlighted line is kept for your teacher.");
    postState({
      page_no: activePageNo,
      line_index: heardRef.current,
      expected_index: expectedRef.current,
      status: "paused",
      transcript,
    });
  }

  const shownPageNo = isStudent && listening ? activePageNo : live?.page_no || activePageNo;
  const shownHeard = isStudent && listening ? heardIndex : live?.line_index ?? null;
  const shownExpected = isStudent && listening ? expectedIndex : live?.expected_index ?? null;
  const shownWrong = isStudent && listening ? wrong : live?.status === "wrong_line";
  const shownStatus = isStudent && listening
    ? wrong
      ? "wrong_line"
      : Number.isInteger(heardIndex)
        ? "matched"
        : "listening"
    : live?.status || "idle";

  const lines = pageData?.lines || [];
  const expectedLine = Number.isInteger(shownExpected) ? lines[shownExpected] : null;
  const heardLine = Number.isInteger(shownHeard) ? lines[shownHeard] : null;

  const statusText =
    shownStatus === "wrong_line"
      ? `Wrong line: heard line ${Number(shownHeard) + 1}, expected line ${Number(shownExpected) + 1}`
      : shownStatus === "matched" || (shownStatus === "listening" && Number.isInteger(shownHeard))
        ? `Line ${Number(shownHeard) + 1} of ${lines.length}`
        : STATUS_LABEL[shownStatus] || "Not started";
  const statusDetail = shownStatus === "idle" ? "The page is ready." : statusText;

  const recentWrong = events.find((e) => e.kind === "wrong_line");

  return (
    <>
      <div className="card recitation-card">
        <div className="section-head">
          <h3>Recitation check</h3>
          {pages.length > 0 && (
            <button className="btn light small" onClick={() => setOpen(true)}>
              Open
            </button>
          )}
        </div>

        {loadingPages ? (
          <p className="muted small">Loading Quran pages…</p>
        ) : pages.length === 0 ? (
          <p className="muted small" style={{ marginTop: 0 }}>
            {isManager
              ? "Attach a text-based Quran page to follow the student's recitation line by line and get a wrong-line alert. For scanned books or general teaching PDFs, use Class PDF above."
              : "Your teacher has not attached a Quran page for this class yet."}
          </p>
        ) : (
          <>
            <div className="kv">
              <span>Page</span>
              <b>{shownPageNo || pages[0].page_no}</b>
            </div>
            <div className="kv">
              <span>Status</span>
              <b className={shownStatus === "wrong_line" ? "text-danger" : ""}>{statusText}</b>
            </div>
            {live?.updated_by_name && !isStudent && (
              <div className="kv">
                <span>Reader</span>
                <b>{live.updated_by_name}</b>
              </div>
            )}
            {shownWrong && (
              <div className="recitation-alert">
                <Icon name="alert" size={15} />
                <span>{statusText}</span>
              </div>
            )}
          </>
        )}

        {error && <div className="alert" style={{ marginTop: 10 }}>{error}</div>}

        <div className="btn-row" style={{ marginTop: 12 }}>
          {pages.length > 0 && (
            <button className="btn light small" onClick={() => setOpen(true)}>
              {isStudent ? "Recite now" : "Follow recitation"}
            </button>
          )}
          {isManager && (
            <button className="btn light small" onClick={() => setShowAdd(true)}>
              <Icon name="plus" size={13} style={{ verticalAlign: "-2px", marginRight: 5 }} />
              Attach page
            </button>
          )}
        </div>
        {recentWrong && !shownWrong && !isStudent && (
          <p className="muted small" style={{ marginBottom: 0 }}>
            Last wrong line: heard {Number(recentWrong.line_index) + 1}, expected{" "}
            {Number(recentWrong.expected_index) + 1}.
          </p>
        )}
      </div>

      {open && (
        <div className="modal-backdrop quran-backdrop" role="dialog" aria-modal="true">
          <div className="quran-modal">
            <header className="quran-head">
              <div>
                <b>Recitation check</b>
                <span className="muted small">
                  {pages.length > 1 ? (
                    <select
                      value={activePageNo || ""}
                      onChange={(e) => setActivePageNo(Number(e.target.value))}
                      className="quran-page-select"
                    >
                      {pages.map((p) => (
                        <option key={p.page_no} value={p.page_no}>
                          Quran page {p.page_no}
                        </option>
                      ))}
                    </select>
                  ) : (
                    `Quran page ${activePageNo || pages[0]?.page_no || ""}`
                  )}
                </span>
              </div>
              <button className="quran-close" onClick={() => setOpen(false)} aria-label="Close">
                <Icon name="close" size={18} />
              </button>
            </header>

            <div className="quran-body">
              <div className="quran-stage">
                {pageData ? (
                  <PageViewer
                    page={pageData}
                    heardIndex={shownHeard}
                    expectedIndex={shownExpected}
                    wrong={shownWrong}
                  />
                ) : (
                  <div className="quran-loading muted small">Loading page…</div>
                )}
              </div>

              <aside className="quran-side">
                <div className={`quran-status ${shownStatus}`}>
                  <span className="quran-status-dot" />
                  <div>
                    <b>{STATUS_LABEL[shownStatus] || "Not started"}</b>
                    <small>{statusDetail}</small>
                  </div>
                </div>

                {shownWrong && (
                  <div className="recitation-alert">
                    <Icon name="alert" size={15} />
                    <span>
                      Heard line {Number(shownHeard) + 1}. The student should be on line{" "}
                      {Number(shownExpected) + 1}.
                    </span>
                  </div>
                )}

                {heardLine && (
                  <div className="quran-line-card">
                    <span>Heard line</span>
                    <p dir="rtl" lang="ar">
                      {heardLine.text}
                    </p>
                  </div>
                )}
                {expectedLine && shownWrong && (
                  <div className="quran-line-card expected">
                    <span>Expected line</span>
                    <p dir="rtl" lang="ar">
                      {expectedLine.text}
                    </p>
                  </div>
                )}

                <div className="quran-transcript">
                  <span>Live transcript</span>
                  <p dir="rtl" lang="ar">
                    {transcript || live?.transcript || "Nothing heard yet."}
                  </p>
                </div>

                {isStudent ? (
                  <div className="quran-actions">
                    {listening ? (
                      <button className="danger" onClick={stopListening}>
                        <Icon name="square" size={11} style={{ verticalAlign: "0", marginRight: 5 }} />
                        Stop recitation
                      </button>
                    ) : (
                      <button onClick={startListening}>
                        <Icon name="mic" size={15} style={{ verticalAlign: "-2px", marginRight: 5 }} />
                        Start recitation
                      </button>
                    )}
                    <p className="muted small">
                      Use headphones during the call. The app listens to your microphone and highlights the line
                      it recognises; your teacher sees the same page.
                    </p>
                  </div>
                ) : (
                  <p className="muted small">
                    {live?.updated_by_name
                      ? `${live.updated_by_name} is reading. This page updates automatically; the student is not notified.`
                      : "Waiting for the student to start reciting."}
                  </p>
                )}

                {notice && <div className="alert info">{notice}</div>}
                {error && <div className="alert">{error}</div>}

                {events.length > 0 && !isStudent && (
                  <div className="quran-events">
                    <span>Recent alerts</span>
                    {events.slice(0, 4).map((e) => (
                      <div key={e.id} className="quran-event">
                        <b>Wrong line</b>
                        <small>
                          {e.student_name || "Student"} · heard {Number(e.line_index) + 1}, expected{" "}
                          {Number(e.expected_index) + 1}
                        </small>
                      </div>
                    ))}
                  </div>
                )}
              </aside>
            </div>
          </div>
        </div>
      )}

      {showAdd && (
        <AddPageModal
          classId={classId}
          onClose={() => setShowAdd(false)}
          onAdded={async (pageNo) => {
            setShowAdd(false);
            setNotice(`Quran page ${pageNo} attached.`);
            await loadPages();
            setActivePageNo(pageNo);
            setOpen(true);
          }}
        />
      )}
    </>
  );
}

function AddPageModal({ classId, onClose, onAdded }) {
  const [file, setFile] = useState(null);
  const [doc, setDoc] = useState(null);
  const [filePage, setFilePage] = useState(1);
  const [quranPage, setQuranPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);

  async function pickFile(event) {
    const chosen = event.target.files?.[0];
    if (!chosen) return;
    setError("");
    setPreview(null);
    if (chosen.type !== "application/pdf" && !chosen.name.toLowerCase().endsWith(".pdf")) {
      setError("Choose a PDF file.");
      return;
    }
    try {
      const loaded = await openPdf(chosen);
      setFile(chosen);
      setDoc(loaded);
      setFilePage(1);
      const rendered = await renderPdfPage(loaded, 1);
      if (!rendered.lines.length) {
        setError(
          "This PDF has no text layer, so line highlighting is not possible. Attach it with Class PDF for normal teaching instead."
        );
        setDoc(null);
        return;
      }
      setPreview(rendered);
    } catch (e) {
      setError(e.message || "Could not read this PDF.");
    }
  }

  async function changeFilePage(value) {
    const n = Number(value);
    setFilePage(n);
    if (!doc) return;
    try {
      setPreview(await renderPdfPage(doc, n));
    } catch (e) {
      setError(e.message || "Could not render this page.");
    }
  }

  async function addPage() {
    if (!doc || !preview) return;
    setBusy(true);
    setError("");
    try {
      await api(`/recitation/classes/${classId}/pages`, {
        method: "POST",
        body: {
          page_no: Number(quranPage),
          image_data: preview.dataUrl,
          width: preview.width,
          height: preview.height,
          lines: preview.lines,
        },
      });
      await onAdded(Number(quranPage));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card quran-add">
        <h3>Attach a Quran page</h3>
        <p className="muted small" style={{ marginTop: 0 }}>
          Choose a text-based Quran PDF. The page is rendered as an image and its lines are stored so the app can
          highlight the line being recited.
        </p>

        <label className="field-label">PDF file</label>
        <input type="file" accept="application/pdf,.pdf" onChange={pickFile} />

        {doc && (
          <div className="quran-add-fields">
            <div>
              <label className="field-label">Page in the file</label>
              <input
                type="number"
                min={1}
                max={doc.numPages}
                value={filePage}
                onChange={(e) => changeFilePage(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label">Quran page number</label>
              <input
                type="number"
                min={1}
                max={604}
                value={quranPage}
                onChange={(e) => setQuranPage(e.target.value)}
              />
            </div>
          </div>
        )}

        {preview && (
          <div className="quran-add-preview">
            <img src={preview.dataUrl} alt="Page preview" />
            <span className="muted small">{preview.lines.length} text lines found</span>
          </div>
        )}

        {error && <div className="alert">{error}</div>}

        <div className="btn-row" style={{ marginTop: 16 }}>
          <button disabled={!preview || busy} onClick={addPage}>
            {busy ? "Attaching…" : "Attach page"}
          </button>
          <button type="button" className="light" onClick={onClose} disabled={busy}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
