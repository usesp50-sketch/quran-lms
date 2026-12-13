import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { isNativeShell } from "../api";
import Icon from "../components/Icon";

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "Q";

export default function More() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const groups = [
    {
      title: "Learning",
      items: [
        ["/homework", "book", "Homework", "Marked PDF homework"],
        ["/courses", "book", "Courses", "Lessons and curriculum"],
        ["/recordings", "playSquare", "Recordings", "Watch past classes"],
        ["/quizzes", "chart", "Quizzes", "Practice and score"],
        ["/assignments", "mic", "Tilawat", "Recitation homework"],
        ["/exams", "chart", "Exams", "Results and grades"],
      ],
    },
    {
      title: "Academy",
      items: [
        ["/classes", "video", "Classes", "Your 30-minute classes"],
        ...(user.role === "student" ? [] : [["/students", "users", "Students", "Profiles and progress"]]),
        ...(user.role === "student" ? [] : [["/admin/enrollments", "folder", "Enrollments", "Course requests"]]),
        ...(user.role === "admin" ? [["/admin/safety", "alert", "Class safety", "Flagged words and alerts"]] : []),
        ...(user.role === "admin" ? [["/admin/users", "sliders", "Users", "Approvals and roles"]] : []),
      ],
    },
  ];

  function handleLogout() {
    logout();
    navigate("/login");
  }

  return (
    <>
      <section className="section-card" style={{ marginBottom: 16 }}>
        <div className="profile-head">
          <div className="avatar big">{initials(user.name)}</div>
          <div>
            <h2>{user.name}</h2>
            <p>{user.email}</p>
          </div>
        </div>
      </section>

      {groups.map((group) =>
        group.items.length ? (
          <section key={group.title} style={{ marginBottom: 18 }}>
            <div className="section-head">
              <h3>{group.title}</h3>
            </div>
            <div className="more-grid">
              {group.items.map(([to, icon, title, sub]) => (
                <Link className="more-tile" to={to} key={to}>
                  <span className="ico">
                    <Icon name={icon} size={20} />
                  </span>
                  <b>{title}</b>
                  <small>{sub}</small>
                </Link>
              ))}
            </div>
          </section>
        ) : null
      )}

      <section className="section-card">
        <div className="data-list">
          <Link className="data-row" to="/profile">
            <div className="main">
              <b>Profile &amp; settings</b>
              <small>Account details and app info</small>
            </div>
            <span className="pill">Open</span>
          </Link>
          {isNativeShell() ? (
            <Link className="data-row" to="/connect">
              <div className="main">
                <b>Academy server</b>
                <small>Change the address this app connects to</small>
              </div>
              <span className="pill">Open</span>
            </Link>
          ) : null}
          <div className="data-row">
            <div className="main">
              <b>Logout</b>
              <small>Sign out on this device</small>
            </div>
            <button className="small danger" onClick={handleLogout}>
              <Icon name="logout" size={14} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              Logout
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
