import { Navigate, Route, Routes, Outlet } from "react-router-dom";
import { useAuth } from "./auth";
import { getServerBase, isNativeShell } from "./api";
import Layout from "./pages/Layout";
import Connect from "./pages/Connect";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Pending from "./pages/Pending";
import Dashboard from "./pages/Dashboard";
import AdminUsers from "./pages/AdminUsers";
import Courses from "./pages/Courses";
import CourseForm from "./pages/CourseForm";
import CourseDetail from "./pages/CourseDetail";
import Enrollments from "./pages/Enrollments";
import Classes from "./pages/Classes";
import ClassAssignmentForm from "./pages/ClassAssignmentForm";
import ClassRoom from "./pages/ClassRoom";
import RecordWindow from "./pages/RecordWindow";
import Recordings from "./pages/Recordings";
import RecordingForm from "./pages/RecordingForm";
import Quizzes from "./pages/Quizzes";
import QuizForm from "./pages/QuizForm";
import QuizDetail from "./pages/QuizDetail";
import Assignments from "./pages/Assignments";
import AssignmentForm from "./pages/AssignmentForm";
import AssignmentDetail from "./pages/AssignmentDetail";
import Homework from "./pages/Homework";
import HomeworkDetail from "./pages/HomeworkDetail";
import Exams from "./pages/Exams";
import ExamForm from "./pages/ExamForm";
import ExamDetail from "./pages/ExamDetail";
import Students from "./pages/Students";
import StudentProfile from "./pages/StudentProfile";
import Messages from "./pages/Messages";
import More from "./pages/More";
import Profile from "./pages/Profile";
import Safety from "./pages/Safety";

function Protected() {
  const { user } = useAuth();
  return user ? <Outlet /> : <Navigate to="/login" replace />;
}

function AdminOnly() {
  const { user } = useAuth();
  return user?.role === "admin" ? <Outlet /> : <Navigate to="/" replace />;
}

function ManagerOnly() {
  const { user } = useAuth();
  return user?.role === "admin" || user?.role === "teacher" ? (
    <Outlet />
  ) : (
    <Navigate to="/courses" replace />
  );
}

function ChatOnly() {
  const { user } = useAuth();
  return user?.role === "teacher" || user?.role === "student" ? (
    <Outlet />
  ) : (
    <Navigate to="/" replace />
  );
}

function TeacherOnly() {
  const { user } = useAuth();
  return user?.role === "teacher" ? <Outlet /> : <Navigate to="/classes" replace />;
}

export default function App() {
  if (isNativeShell() && !getServerBase()) return <Connect />;

  return (
    <Routes>
      <Route path="/connect" element={<Connect embedded />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/pending" element={<Pending />} />

      <Route element={<Protected />}>
        <Route path="/record/:id" element={<RecordWindow />} />
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="/more" element={<More />} />
          <Route path="/profile" element={<Profile />} />
          <Route element={<ChatOnly />}>
            <Route path="/messages" element={<Messages />} />
          </Route>

          <Route path="/courses" element={<Courses />} />
          <Route path="/courses/:id" element={<CourseDetail />} />
          <Route element={<ManagerOnly />}>
            <Route path="/students" element={<Students />} />
            <Route path="/students/:id" element={<StudentProfile />} />
            <Route path="/courses/new" element={<CourseForm />} />
            <Route path="/courses/:id/edit" element={<CourseForm />} />
            <Route path="/admin/enrollments" element={<Enrollments />} />
            <Route path="/recordings/new" element={<RecordingForm />} />
            <Route path="/recordings/:id/edit" element={<RecordingForm />} />
            <Route path="/quizzes/new" element={<QuizForm />} />
            <Route path="/quizzes/:id/edit" element={<QuizForm />} />
            <Route path="/assignments/new" element={<AssignmentForm />} />
            <Route path="/assignments/:id/edit" element={<AssignmentForm />} />
            <Route path="/exams/new" element={<ExamForm />} />
            <Route path="/exams/:id/edit" element={<ExamForm />} />
          </Route>

          <Route element={<TeacherOnly />}>
            <Route path="/classes/new" element={<ClassAssignmentForm />} />
            <Route path="/class-assignments/:id/edit" element={<ClassAssignmentForm />} />
          </Route>

          <Route path="/classes" element={<Classes />} />
          <Route path="/classes/:id" element={<ClassRoom />} />
          <Route path="/recordings" element={<Recordings />} />
          <Route path="/quizzes" element={<Quizzes />} />
          <Route path="/quizzes/:id" element={<QuizDetail />} />
          <Route path="/assignments" element={<Assignments />} />
          <Route path="/assignments/:id" element={<AssignmentDetail />} />
          <Route path="/homework" element={<Homework />} />
          <Route path="/homework/:id" element={<HomeworkDetail />} />
          <Route path="/exams" element={<Exams />} />
          <Route path="/exams/:id" element={<ExamDetail />} />

          <Route element={<AdminOnly />}>
            <Route path="/admin/users" element={<AdminUsers />} />
            <Route path="/admin/safety" element={<Safety />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
