import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { api } from "../api";
import ClassAlarm from "../components/ClassAlarm";

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "Q";

const PAGE_TITLES = [
  [/^\/$/, "Home"],
  [/^\/classes\/new$/, "Schedule class"],
  [/^\/classes\/[^/]+\/edit$/, "Edit class"],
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
  [/^\/exams/, "Exams"],
  [/^\/admin\/users$/, "Users"],
  [/^\/admin\/enrollments$/, "Enrollments"],
  [/^\/more$/, "More"],
  [/^\/profile$/, "Profile"],
];

function titleFor(path) {
  const hit = PAGE_TITLES.find(([re]) => re.test(path));
  return hit ? hit[1] : "Quran Academy";
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [pendingReschedules, setPendingReschedules] = useState(0);

  useEffect(() => {
    if (user?.role !== "teacher" && user?.role !== "admin") return;
    api("/classes/reschedule/requests")
      .then((d) => setPendingReschedules((d.requests || []).length))
      .catch(() => {});
  }, [user?.role, location.pathname]);

  function handleLogout() {
    logout();
    navigate("/login");
  }

  const isTeacher = user?.role === "teacher";
  const isAdmin = user?.role === "admin";

  const mainNav = [
    { to: "/", icon: "🏠", label: "Home", end: true },
    { to: "/classes", icon: "🎥", label: "Classes", badge: isTeacher ? pendingReschedules : 0 },
    ...(!isAdmin ? [] : [{ to: "/students", icon: "🧑‍🎓", label: "Students" }]),
    ...(isTeacher ? [{ to: "/students", icon: "🧑‍🎓", label: "My students" }] : []),
    { to: "/courses", icon: "📚", label: "Courses" },
    { to: "/recordings", icon: "🎬", label: "Recordings" },
  ];

  const learnNav = [
    { to: "/quizzes", icon: "📝", label: "Quizzes" },
    { to: "/assignments", icon: "🎙️", label: "Tilawat" },
    { to: "/exams", icon: "📊", label: "Exams" },
  ];

  const manageNav = [
    ...(isTeacher || isAdmin ? [{ to: "/admin/enrollments", icon: "🗂️", label: "Enrollments" }] : []),
    ...(isAdmin ? [{ to: "/admin/users", icon: "👥", label: "Users" }] : []),
  ];

  const bottomNav = isTeacher
    ? [
        { to: "/", icon: "🏠", label: "Home", end: true },
        { to: "/classes", icon: "🎥", label: "Classes" },
        { to: "/students", icon: "🧑‍🎓", label: "Students" },
        { to: "/recordings", icon: "🎬", label: "Recordings" },
        { to: "/more", icon: "⋯", label: "More" },
      ]
    : isAdmin
      ? [
          { to: "/", icon: "🏠", label: "Home", end: true },
          { to: "/classes", icon: "🎥", label: "Classes" },
          { to: "/students", icon: "🧑‍🎓", label: "Students" },
          { to: "/admin/users", icon: "👥", label: "Users" },
          { to: "/more", icon: "⋯", label: "More" },
        ]
      : [
          { to: "/", icon: "🏠", label: "Home", end: true },
          { to: "/classes", icon: "🎥", label: "Classes" },
          { to: "/courses", icon: "📚", label: "Courses" },
          { to: "/recordings", icon: "🎬", label: "Recordings" },
          { to: "/more", icon: "⋯", label: "More" },
        ];

  const title =
    location.pathname === "/" ? `Assalam-o-Alaikum, ${String(user?.name || "").split(" ")[0]}` : titleFor(location.pathname);

  return (
    <div className="app-shell">
      <aside className="app-side">
        <div className="app-brand">
          <div className="app-logo">☾</div>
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
              <span className="ico">{item.icon}</span>
              {item.label}
              {item.badge > 0 && <span className="nav-badge">{item.badge}</span>}
            </NavLink>
          ))}

          <div className="nav-label">Learning</div>
          {learnNav.map((item) => (
            <NavLink key={item.to} to={item.to}>
              <span className="ico">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}

          {manageNav.length > 0 && <div className="nav-label">Manage</div>}
          {manageNav.map((item) => (
            <NavLink key={item.to} to={item.to}>
              <span className="ico">{item.icon}</span>
              {item.label}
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
        <div className="app-wrap">
          <header className="app-topbar">
            <div>
              <div className="eyebrow">Quran Academy</div>
              <h1>{title}</h1>
            </div>
            <div className="app-topbar-right">
              <span className="role-chip">{user?.role}</span>
              <NavLink className="app-avatar-link" to="/profile" aria-label="Profile">
                <span className="avatar">{initials(user?.name)}</span>
              </NavLink>
            </div>
          </header>

          <Outlet />
        </div>
      </main>

      <nav className="bottom-nav">
        {bottomNav.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end}>
            <span className="ico">{item.icon}</span>
            {item.label}
          </NavLink>
        ))}
      </nav>

      <ClassAlarm />
    </div>
  );
}
