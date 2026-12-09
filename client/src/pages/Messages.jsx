import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import Icon from "../components/Icon";

const toUtcDate = (d) =>
  new Date(String(d).trim().endsWith("Z") ? d : `${String(d).trim().replace(" ", "T")}Z`);

const fmtTime = (d) =>
  toUtcDate(d).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

const fmtWhen = (d) => {
  if (!d) return "";
  const date = toUtcDate(d);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return fmtTime(d);
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
};

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "Q";

export default function Messages() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [details, setDetails] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [newMode, setNewMode] = useState(user.role === "teacher" ? "group" : "direct");
  const [groupTitle, setGroupTitle] = useState("");
  const [selected, setSelected] = useState([]);
  const [showManage, setShowManage] = useState(false);
  const [renameTitle, setRenameTitle] = useState("");
  const [addMember, setAddMember] = useState("");
  const [showLink, setShowLink] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkName, setLinkName] = useState("");
  const endRef = useRef(null);
  const appRef = useRef(null);

  const active = useMemo(
    () => conversations.find((c) => c.id === activeId) || null,
    [conversations, activeId]
  );

  async function loadConversations() {
    const d = await api("/chat/conversations");
    setConversations(d.conversations || []);
  }

  async function loadContacts() {
    const d = await api("/chat/contacts");
    setContacts(d.contacts || []);
  }

  async function loadMessages(id, quiet = false) {
    if (!id) return;
    const d = await api(`/chat/conversations/${id}/messages`);
    setMessages(d.messages || []);
    const info = await api(`/chat/conversations/${id}`);
    setDetails(info);
    setRenameTitle(info.conversation?.title || "");
    if (!quiet) setError("");
  }

  useEffect(() => {
    Promise.all([loadConversations(), loadContacts()])
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!activeId) return undefined;
    loadMessages(activeId).catch((e) => setError(e.message));
    const timer = setInterval(() => {
      loadMessages(activeId, true).catch(() => {});
      loadConversations().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [activeId]);

  useEffect(() => {
    if (!activeId) return undefined;
    const timer = setInterval(() => {
      loadConversations().catch(() => {});
    }, 8000);
    return () => clearInterval(timer);
  }, [activeId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  // Fill the app viewport under the topbar, above the mobile bottom nav.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    const fit = () => {
      const el = appRef.current;
      if (!el) return;
      const topbar = document.querySelector(".app-topbar");
      const gap = topbar ? parseFloat(getComputedStyle(topbar).marginBottom) || 0 : 0;
      const top = topbar ? topbar.getBoundingClientRect().bottom + gap : 0;
      const nav = document.querySelector(".bottom-nav");
      const navH =
        nav && getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect().height : 0;
      el.style.height = `${Math.max(340, Math.round(window.innerHeight - top - navH - 6))}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  function openConversation(id) {
    setActiveId(id);
    setMessages([]);
    setDetails(null);
    setNotice("");
    setShowManage(false);
    setShowLink(false);
  }

  function openNew(mode) {
    setNewMode(mode || (user.role === "teacher" ? "group" : "direct"));
    setGroupTitle("");
    setSelected([]);
    setError("");
    setShowNew(true);
  }

  async function startDirect(contactId) {
    try {
      const d = await api("/chat/conversations", {
        method: "POST",
        body: { type: "direct", user_id: contactId },
      });
      setShowNew(false);
      await loadConversations();
      openConversation(d.id);
    } catch (e) {
      setError(e.message);
    }
  }

  async function createGroup(e) {
    e.preventDefault();
    if (!groupTitle.trim()) return;
    try {
      const d = await api("/chat/conversations", {
        method: "POST",
        body: { type: "group", title: groupTitle.trim(), member_ids: selected },
      });
      setShowNew(false);
      setGroupTitle("");
      setSelected([]);
      await loadConversations();
      openConversation(d.id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function send(e) {
    e.preventDefault();
    if (!activeId || sending) return;
    const text = body.trim();
    const url = linkUrl.trim();
    if (!text && !url) return;
    setSending(true);
    setError("");
    try {
      await api(`/chat/conversations/${activeId}/messages`, {
        method: "POST",
        body: {
          body: text,
          attachment_url: url || undefined,
          attachment_name: linkName.trim() || undefined,
        },
      });
      setBody("");
      setLinkUrl("");
      setLinkName("");
      setShowLink(false);
      await loadMessages(activeId, true);
      await loadConversations();
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  }

  async function addMemberToGroup() {
    if (!activeId || !addMember) return;
    try {
      await api(`/chat/conversations/${activeId}/members`, {
        method: "POST",
        body: { user_id: Number(addMember) },
      });
      setAddMember("");
      setNotice("Member added.");
      await loadMessages(activeId, true);
      await loadConversations();
    } catch (e) {
      setError(e.message);
    }
  }

  async function removeMember(memberId) {
    if (!activeId) return;
    try {
      await api(`/chat/conversations/${activeId}/members/${memberId}`, { method: "DELETE" });
      setNotice("Member removed.");
      await loadMessages(activeId, true);
      await loadConversations();
    } catch (e) {
      setError(e.message);
    }
  }

  async function renameGroup(e) {
    e.preventDefault();
    if (!activeId || renameTitle.trim().length < 2) return;
    try {
      await api(`/chat/conversations/${activeId}`, {
        method: "PATCH",
        body: { title: renameTitle.trim() },
      });
      setNotice("Group renamed.");
      await loadMessages(activeId, true);
      await loadConversations();
    } catch (e) {
      setError(e.message);
    }
  }

  async function deleteGroup() {
    if (!activeId) return;
    if (!window.confirm("Delete this group and all of its messages?")) return;
    try {
      await api(`/chat/conversations/${activeId}`, { method: "DELETE" });
      setActiveId(null);
      setShowManage(false);
      await loadConversations();
    } catch (e) {
      setError(e.message);
    }
  }

  const myRole = details?.my_role;
  const members = details?.members || [];
  const memberIds = new Set(members.map((m) => m.id));
  const addable = contacts.filter((c) => !memberIds.has(c.id));

  const titleFor = (c) => (c.type === "group" ? c.title : c.peer_name || "Direct chat");

  if (user.role === "admin") return <div className="alert">Chat is not available for admin accounts.</div>;

  return (
    <>
      <div className="messages-app" ref={appRef}>
        {error && <div className="alert chat-alert">{error}</div>}
        {notice && <div className="alert info chat-alert">{notice}</div>}

        <div className={`chat-shell${activeId ? " has-active" : ""}`}>
          <aside className="chat-list">
            <div className="chat-list-head">
              <div className="chat-list-head-top">
                <b>Conversations</b>
                <span className="pill">{conversations.length}</span>
              </div>
              <div className="chat-list-actions">
                {user.role === "teacher" ? (
                  <>
                    <button className="chat-action" onClick={() => openNew("direct")}>
                      <Icon name="chat" size={14} />
                      New chat
                    </button>
                    <button className="chat-action solid" onClick={() => openNew("group")}>
                      <Icon name="plus" size={14} />
                      New group
                    </button>
                  </>
                ) : (
                  <button className="chat-action solid" onClick={() => openNew("direct")}>
                    <Icon name="chat" size={14} />
                    Message teacher
                  </button>
                )}
              </div>
            </div>
            <div className="chat-list-scroll">
              {loading ? (
                <div className="chat-empty">Loading conversations…</div>
              ) : conversations.length === 0 ? (
                <div className="chat-empty">
                  <Icon name="chat" size={26} />
                  <b>No conversations yet</b>
                  <span>
                    {user.role === "teacher"
                      ? "Start a chat with a student or create a group."
                      : "Start a direct message with your teacher."}
                  </span>
                </div>
              ) : (
                conversations.map((c) => (
                  <button
                    key={c.id}
                    className={`chat-item${c.id === activeId ? " active" : ""}`}
                    onClick={() => openConversation(c.id)}
                  >
                    <span className={`chat-avatar${c.type === "group" ? " group" : ""}`}>
                      {c.type === "group" ? (
                        <Icon name="users" size={18} />
                      ) : (
                        initials(c.peer_name)
                      )}
                    </span>
                    <span className="chat-item-body">
                      <span className="chat-item-top">
                        <b>{titleFor(c)}</b>
                        <small>{fmtWhen(c.last_at || c.created_at)}</small>
                      </span>
                      <span className="chat-item-sub">
                        <span>
                          {c.last_body || (c.last_attachment ? "Shared a link" : "No messages yet")}
                        </span>
                        {c.unread > 0 && <span className="unread">{c.unread}</span>}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </aside>

          <section className="chat-thread">
          {!active ? (
            <div className="chat-empty thread-empty">
              <Icon name="chat" size={30} />
              <b>Select a conversation</b>
              <span>Messages stay inside the academy app. Nothing is shared outside.</span>
            </div>
          ) : (
            <>
              <header className="chat-head">
                <button className="chat-back" onClick={() => setActiveId(null)} aria-label="Back">
                  <Icon name="arrowLeft" size={18} />
                </button>
                <span className={`chat-avatar${active.type === "group" ? " group" : ""}`}>
                  {active.type === "group" ? <Icon name="users" size={18} /> : initials(active.peer_name)}
                </span>
                <div className="chat-head-info">
                  <b>{titleFor(active)}</b>
                  <small>
                    {active.type === "group"
                      ? `Group · ${members.length} members`
                      : active.peer_role === "teacher"
                        ? "Teacher"
                        : "Student"}
                  </small>
                </div>
                {active.type === "group" && myRole === "admin" && (
                  <button className="btn light small" onClick={() => setShowManage(true)}>
                    Manage
                  </button>
                )}
              </header>

              <div className="chat-messages">
                {messages.length === 0 ? (
                  <div className="chat-empty thread-empty">
                    <b>No messages yet</b>
                    <span>Write the first message below.</span>
                  </div>
                ) : (
                  messages.map((m) => {
                    const mine = m.sender_id === user.id;
                    const system = m.kind === "class_reminder" || !m.sender_id;
                    return (
                      <div key={m.id} className={`bubble-row${mine ? " mine" : ""}${system ? " system" : ""}`}>
                        <div className={`bubble${mine ? " mine" : ""}${system ? " system" : ""}`}>
                          {!mine && (active.type === "group" || system) && (
                            <span className="bubble-name">{system ? "Academy" : m.sender_name}</span>
                          )}
                          {m.body && <p>{m.body}</p>}
                          {m.attachment_url && (
                            <a
                              className="bubble-link"
                              href={m.attachment_url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <Icon name="link" size={15} />
                              <span>{m.attachment_name || m.attachment_url}</span>
                            </a>
                          )}
                          <span className="bubble-time">{fmtTime(m.created_at)}</span>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              <form className="chat-compose" onSubmit={send}>
                {showLink && (
                  <div className="chat-link-row">
                    <input
                      value={linkUrl}
                      onChange={(e) => setLinkUrl(e.target.value)}
                      placeholder="https://… (class, recording, or any link)"
                    />
                    <input
                      value={linkName}
                      onChange={(e) => setLinkName(e.target.value)}
                      placeholder="Label (optional)"
                    />
                  </div>
                )}
                <div className="chat-compose-row">
                  <button
                    type="button"
                    className={`chat-icon-btn${showLink ? " on" : ""}`}
                    onClick={() => setShowLink((v) => !v)}
                    aria-label="Share a link"
                  >
                    <Icon name="link" size={18} />
                  </button>
                  <textarea
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder="Write a message…"
                    rows={1}
                    maxLength={4000}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send(e);
                      }
                    }}
                  />
                  <button
                    className="chat-send"
                    disabled={sending || (!body.trim() && !linkUrl.trim())}
                    aria-label="Send"
                  >
                    <Icon name="send" size={18} />
                  </button>
                </div>
              </form>
            </>
          )}
          </section>
        </div>
      </div>

      {showNew && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card chat-modal">
            <h3>{user.role === "teacher" ? "Start a conversation" : "Message your teacher"}</h3>
            {user.role === "teacher" && (
              <div className="seg-tabs" style={{ marginBottom: 14 }}>
                <button className={newMode === "group" ? "active" : ""} onClick={() => setNewMode("group")}>
                  New group
                </button>
                <button className={newMode === "direct" ? "active" : ""} onClick={() => setNewMode("direct")}>
                  Direct message
                </button>
              </div>
            )}

            {newMode === "group" && user.role === "teacher" ? (
              <form onSubmit={createGroup}>
                <label className="field-label">Group name</label>
                <input
                  value={groupTitle}
                  onChange={(e) => setGroupTitle(e.target.value)}
                  placeholder="e.g. Nazira — Evening batch"
                  maxLength={80}
                  required
                />
                <label className="field-label" style={{ marginTop: 14 }}>
                  Students
                </label>
                <div className="member-picker">
                  {contacts.length === 0 ? (
                    <p className="muted small">No students are assigned to you yet.</p>
                  ) : (
                    contacts.map((c) => (
                      <label key={c.id} className="member-row">
                        <input
                          type="checkbox"
                          checked={selected.includes(c.id)}
                          onChange={(e) =>
                            setSelected((prev) =>
                              e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)
                            )
                          }
                        />
                        <span className="chat-avatar">{initials(c.name)}</span>
                        <span>
                          <b>{c.name}</b>
                          <small>{c.email}</small>
                        </span>
                      </label>
                    ))
                  )}
                </div>
                <div className="btn-row" style={{ marginTop: 18 }}>
                  <button disabled={!groupTitle.trim()}>Create group</button>
                  <button type="button" className="light" onClick={() => setShowNew(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <>
                <p className="muted small">
                  {user.role === "teacher"
                    ? "Only your own students appear here."
                    : "Only your teachers appear here. Students cannot message each other."}
                </p>
                <div className="member-picker">
                  {contacts.length === 0 ? (
                    <p className="muted small">No contacts available yet.</p>
                  ) : (
                    contacts.map((c) => (
                      <button key={c.id} className="member-row pick" onClick={() => startDirect(c.id)}>
                        <span className="chat-avatar">{initials(c.name)}</span>
                        <span>
                          <b>{c.name}</b>
                          <small>{c.role === "teacher" ? "Teacher" : "Student"} · {c.email}</small>
                        </span>
                        <Icon name="arrowRight" size={16} style={{ marginLeft: "auto" }} />
                      </button>
                    ))
                  )}
                </div>
                <div className="btn-row" style={{ marginTop: 18 }}>
                  <button type="button" className="light" onClick={() => setShowNew(false)}>
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {showManage && active?.type === "group" && myRole === "admin" && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card chat-modal">
            <h3>Manage group</h3>
            <form onSubmit={renameGroup} className="manage-row">
              <input
                value={renameTitle}
                onChange={(e) => setRenameTitle(e.target.value)}
                maxLength={80}
                placeholder="Group name"
              />
              <button className="small">Rename</button>
            </form>

            <label className="field-label" style={{ marginTop: 18 }}>
              Members ({members.length})
            </label>
            <div className="member-picker">
              {members.map((m) => (
                <div key={m.id} className="member-row">
                  <span className="chat-avatar">{initials(m.name)}</span>
                  <span>
                    <b>{m.name}</b>
                    <small>
                      {m.member_role === "admin" ? "Group admin" : m.role === "teacher" ? "Teacher" : "Student"}
                    </small>
                  </span>
                  {m.id !== user.id && (
                    <button className="small danger" onClick={() => removeMember(m.id)}>
                      Remove
                    </button>
                  )}
                </div>
              ))}
            </div>

            {addable.length > 0 && (
              <div className="manage-row" style={{ marginTop: 14 }}>
                <select value={addMember} onChange={(e) => setAddMember(e.target.value)}>
                  <option value="">Add a student…</option>
                  {addable.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button className="small" disabled={!addMember} onClick={addMemberToGroup}>
                  Add
                </button>
              </div>
            )}

            <div className="btn-row" style={{ marginTop: 20, justifyContent: "space-between" }}>
              <button className="danger" onClick={deleteGroup}>
                Delete group
              </button>
              <button className="light" onClick={() => setShowManage(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
