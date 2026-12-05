import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";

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
        ["/courses", "📚", "Courses", "Lessons and curriculum"],
        ["/recordings", "🎬", "Recordings", "Watch past classes"],
        ["/quizzes", "📝", "Quizzes", "Practice and score"],
        ["/assignments", "🎙️", "Tilawat", "Recitation homework"],
        ["/exams", "📊", "Exams", "Results and grades"],
      ],
    },
    {
      title: "Academy",
      items: [
        ["/classes", "🎥", "Classes", "Your 30-minute classes"],
        ...(user.role === "student" ? [] : [["/students", "🧑‍🎓", "Students", "Profiles and progress"]]),
        ...(user.role === "student" ? [] : [["/admin/enrollments", "🗂️", "Enrollments", "Course requests"]]),
        ...(user.role === "admin" ? [["/admin/users", "👥", "Users", "Approvals and roles"]] : []),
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
                  <span className="ico">{icon}</span>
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
          <div className="data-row">
            <div className="main">
              <b>Logout</b>
              <small>Sign out on this device</small>
            </div>
            <button className="small danger" onClick={handleLogout}>
              Logout
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
