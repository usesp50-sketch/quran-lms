import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { api } from "../api";
import ClassAlarm from "../components/ClassAlarm";
import Icon from "../components/Icon";
import { PageFade } from "../components/Motion";

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "Q";

const PAGE_TITLES = [
  [/^\/$/, "Home"],
  [/^\/classes\/new$/, "Assign daily class"],
  [/^\/class-assignments\/[^/]+\/edit$/, "Edit daily class"],
  [/^\/classes\/[^/]+$/, "Class room"],
  [/^\/classes$/, "Classes"],
  [/^\/students\/[^/]+$/, "Student profile"],
  [/^\/students$/, "My students"],
  [/^\/courses\/new$/, "New course"],
  [/^\/courses\/[^/]+\/edit$/, "Edit course"],
  [/^\/courses\/[^/]+$/, "Course"],
  [/^\/courses$/, "Courses"],
  [/^\/recordings/, "Recordings"],
  [/^\/quizzes/, "Quizzes"],
  [/^\/assignments/, "Tilawat"],
  [/^\/homework\/[^/]+$/, "Homework"],
  [/^\/homework$/, "Homework"],
  [/^\/exams/, "Exams"],
  [/^\/admin\/safety$/, "Class safety"],
  [/^\/admin\/users$/, "Users"],
  [/^\/admin\/enrollments$/, "Enrollments"],
  [/^\/messages$/, "Messages"],
  [/^\/more$/, "More"],
  [/^\/profile$/, "Profile"],
];

function titleFor(path) {
  const hit = PAGE_TITLES.find(([re]) => re.test(path));
  return hit ? hit[1] : "Quran Academy";
}

// Where the back button goes when there is no browser history to return to.
function parentFor(path) {
  if (path === "/profile") return "/";
  if (path === "/admin/enrollments") return "/more";
  if (path === "/admin/safety") return "/more";
  if (path === "/classes/new") return "/classes";
  if (path.startsWith("/class-assignments/")) return "/classes";
  for (const section of ["courses", "recordings", "quizzes", "assignments", "homework", "exams"]) {
    if (path === `/${section}`) return "/more";
    if (path.startsWith(`/${section}/`)) return `/${section}`;
  }
  return "/";
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [pendingReschedules, setPendingReschedules] = useState(0);
  const [chatUnread, setChatUnread] = useState(0);
  const [safetyUnread, setSafetyUnread] = useState(0);

  useEffect(() => {
    if (user?.role !== "teacher" && user?.role !== "admin") return;
    api("/classes/reschedule/requests")
      .then((d) => setPendingReschedules((d.requests || []).length))
      .catch(() => {});
  }, [user?.role, location.pathname]);

  useEffect(() => {
    if (user?.role !== "teacher" && user?.role !== "student") return undefined;
    let cancelled = false;
    const load = () =>
      api("/chat/conversations")
        .then((d) => {
          if (cancelled) return;
          const unread = (d.conversations || []).reduce((sum, c) => sum + Number(c.unread || 0), 0);
          setChatUnread(unread);
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [user?.role, location.pathname]);

  useEffect(() => {
    if (user?.role !== "admin") return undefined;
    let cancelled = false;
    const load = () =>
      api("/safety/summary")
        .then((d) => {
          if (!cancelled) setSafetyUnread(Number(d.unread || 0));
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, 20000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [user?.role, location.pathname]);

  function handleLogout() {
    logout();
    navigate("/login");
  }

  const isTeacher = user?.role === "teacher";
  const isAdmin = user?.role === "admin";

  const mainNav = [
    { to: "/", icon: "home", label: "Home", end: true },
    { to: "/classes", icon: "video", label: "Classes", badge: isTeacher ? pendingReschedules : 0 },
    ...(isAdmin ? [] : [{ to: "/messages", icon: "chat", label: "Messages", badge: chatUnread }]),
    ...(isAdmin ? [{ to: "/students", icon: "users", label: "Students" }] : []),
    ...(isTeacher ? [{ to: "/students", icon: "users", label: "My students" }] : []),
    { to: "/courses", icon: "book", label: "Courses" },
    { to: "/recordings", icon: "playSquare", label: "Recordings" },
  ];

  const learnNav = [
    { to: "/quizzes", icon: "chart", label: "Quizzes" },
    { to: "/assignments", icon: "mic", label: "Tilawat" },
    { to: "/homework", icon: "book", label: "Homework" },
    { to: "/exams", icon: "chart", label: "Exams" },
  ];

  const manageNav = [
    ...(isTeacher || isAdmin ? [{ to: "/admin/enrollments", icon: "folder", label: "Enrollments" }] : []),
    ...(isAdmin ? [{ to: "/admin/safety", icon: "alert", label: "Class safety", badge: safetyUnread }] : []),
    ...(isAdmin ? [{ to: "/admin/users", icon: "sliders", label: "Users" }] : []),
  ];

  const bottomNav = isTeacher
    ? [
        { to: "/", icon: "home", label: "Home", end: true },
        { to: "/classes", icon: "video", label: "Classes" },
        { to: "/homework", icon: "book", label: "Homework" },
        { to: "/messages", icon: "chat", label: "Messages", badge: chatUnread },
        { to: "/more", icon: "ellipsis", label: "More" },
      ]
    : isAdmin
      ? [
          { to: "/", icon: "home", label: "Home", end: true },
          { to: "/classes", icon: "video", label: "Classes" },
          { to: "/students", icon: "users", label: "Students" },
          { to: "/admin/safety", icon: "alert", label: "Safety", badge: safetyUnread },
          { to: "/more", icon: "ellipsis", label: "More" },
        ]
      : [
          { to: "/", icon: "home", label: "Home", end: true },
          { to: "/classes", icon: "video", label: "Classes" },
          { to: "/homework", icon: "book", label: "Homework" },
          { to: "/messages", icon: "chat", label: "Messages", badge: chatUnread },
          { to: "/more", icon: "ellipsis", label: "More" },
        ];

  const title =
    location.pathname === "/" ? `Assalam-o-Alaikum, ${String(user?.name || "").split(" ")[0]}` : titleFor(location.pathname);

  // Bottom-nav roots already have a clear way back, so the topbar back button is
  // only shown on section pages, detail pages and forms. The class room keeps
  // its own Back action next to the class controls.
  const path = location.pathname.replace(/\/+$/, "") || "/";
  const tabRoots = [
    "/",
    "/classes",
    "/more",
    ...(isAdmin ? ["/students", "/admin/users"] : isTeacher ? ["/students", "/messages"] : ["/messages", "/recordings"]),
  ];
  const showBack = !tabRoots.includes(path) && !/^\/classes\/\d+$/.test(path);

  function goBack() {
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate(parentFor(path));
  }

  return (
    <div className="app-shell">
      <aside className="app-side">
        <div className="app-brand">
          <div className="app-logo">
            <Icon name="moon" size={22} strokeWidth={1.6} />
          </div>
          <div>
            <div className="app-brand-name">
              Quran<span>.</span>
            </div>
            <div className="app-brand-sub">Academy App</div>
          </div>
        </div>

        <nav className="app-nav">
          {mainNav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}>
              <span className="ico">
                <Icon name={item.icon} size={18} />
              </span>
              {item.label}
              {item.badge > 0 && <span className="nav-badge">{item.badge}</span>}
            </NavLink>
          ))}

          <div className="nav-label">Learning</div>
          {learnNav.map((item) => (
            <NavLink key={item.to} to={item.to}>
              <span className="ico">
                <Icon name={item.icon} size={18} />
              </span>
              {item.label}
              {item.badge > 0 && <span className="nav-badge">{item.badge}</span>}
            </NavLink>
          ))}

          {manageNav.length > 0 && <div className="nav-label">Manage</div>}
          {manageNav.map((item) => (
            <NavLink key={item.to} to={item.to}>
              <span className="ico">
                <Icon name={item.icon} size={18} />
              </span>
              {item.label}
              {item.badge > 0 && <span className="nav-badge">{item.badge}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="app-user">
          <div className="avatar">{initials(user?.name)}</div>
          <div className="who">
            <b>{user?.name}</b>
            <small>{user?.role}</small>
          </div>
          <button onClick={handleLogout}>Logout</button>
        </div>
      </aside>

      <main className="app-main">
        <div className={`app-wrap${path === "/messages" ? " app-wrap-flush" : ""}`}>
          <header className="app-topbar">
            <div className="app-title-block">
              {showBack && (
                <button type="button" className="app-back" onClick={goBack}>
                  <Icon name="arrowLeft" size={14} strokeWidth={2.2} />
                  Back
                </button>
              )}
              <div className="eyebrow">Quran Academy</div>
              <h1 key={path}>{title}</h1>
            </div>
            <div className="app-topbar-right">
              {isAdmin && (
                <NavLink
                  className="topbar-bell"
                  to="/admin/safety"
                  aria-label={`Safety alerts${safetyUnread ? `, ${safetyUnread} new` : ""}`}
                >
                  <Icon name="bell" size={18} />
                  {safetyUnread > 0 && <span className="bell-badge">{safetyUnread > 99 ? "99+" : safetyUnread}</span>}
                </NavLink>
              )}
              <span className="role-chip">{user?.role}</span>
              <NavLink className="app-avatar-link" to="/profile" aria-label="Profile">
                <span className="avatar">{initials(user?.name)}</span>
              </NavLink>
            </div>
          </header>

          <PageFade key={location.pathname}>
            <Outlet />
          </PageFade>
        </div>
      </main>

      <nav className="bottom-nav">
        {bottomNav.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end}>
            <span className="ico">
              <Icon name={item.icon} size={20} />
            </span>
            {item.label}
            {item.badge > 0 && <span className="bottom-badge">{item.badge}</span>}
          </NavLink>
        ))}
      </nav>

      <ClassAlarm />
    </div>
  );
}
