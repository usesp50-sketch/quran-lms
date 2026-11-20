import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login");
  }

  return (
    <div className="layout">
      <aside>
        <div className="brand">
          Quran<span>.</span>
        </div>
        <nav>
          <NavLink to="/" end>
            Dashboard
          </NavLink>
          <NavLink to="/courses">Courses</NavLink>
          <NavLink to="/classes">Classes</NavLink>
          <NavLink to="/recordings">Recordings</NavLink>
          <NavLink to="/quizzes">Quizzes</NavLink>
          <NavLink to="/assignments">Tilawat</NavLink>
          <NavLink to="/exams">Exams</NavLink>
          {user?.role !== "student" && <NavLink to="/admin/enrollments">Enrollments</NavLink>}
          {user?.role !== "teacher" && <NavLink to="/fees">Fees</NavLink>}
          {user?.role === "admin" && <NavLink to="/admin/users">Users</NavLink>}
        </nav>
        <div className="side-bottom">
          <div className="role">{user?.role}</div>
          <button className="ghost" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </aside>

      <main>
        <header>
          <div>
            <div className="eyebrow">QURAN ACADEMY</div>
            <h1>{user?.role === "admin" ? "Admin Panel" : `Assalam-o-Alaikum, ${user?.name}`}</h1>
          </div>
          <div className="user-chip">{user?.email}</div>
        </header>
        <Outlet />
      </main>
    </div>
  );
}
