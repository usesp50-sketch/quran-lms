import { Navigate, Route, Routes, Outlet } from "react-router-dom";
import { useAuth } from "./auth";
import Layout from "./pages/Layout";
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
import ClassForm from "./pages/ClassForm";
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
import Exams from "./pages/Exams";
import ExamForm from "./pages/ExamForm";
import ExamDetail from "./pages/ExamDetail";
import Fees from "./pages/Fees";
import FeeForm from "./pages/FeeForm";
import FeesGenerate from "./pages/FeesGenerate";
import FeeDetail from "./pages/FeeDetail";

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

function FeesAllowed() {
  const { user } = useAuth();
  return user?.role === "teacher" ? <Navigate to="/" replace /> : <Outlet />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/pending" element={<Pending />} />

      <Route element={<Protected />}>
        <Route path="/record/:id" element={<RecordWindow />} />
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />

          <Route path="/courses" element={<Courses />} />
          <Route path="/courses/:id" element={<CourseDetail />} />
          <Route element={<ManagerOnly />}>
            <Route path="/courses/new" element={<CourseForm />} />
            <Route path="/courses/:id/edit" element={<CourseForm />} />
            <Route path="/admin/enrollments" element={<Enrollments />} />
            <Route path="/classes/new" element={<ClassForm />} />
            <Route path="/classes/:id/edit" element={<ClassForm />} />
            <Route path="/recordings/new" element={<RecordingForm />} />
            <Route path="/recordings/:id/edit" element={<RecordingForm />} />
            <Route path="/quizzes/new" element={<QuizForm />} />
            <Route path="/quizzes/:id/edit" element={<QuizForm />} />
            <Route path="/assignments/new" element={<AssignmentForm />} />
            <Route path="/assignments/:id/edit" element={<AssignmentForm />} />
            <Route path="/exams/new" element={<ExamForm />} />
            <Route path="/exams/:id/edit" element={<ExamForm />} />
          </Route>

          <Route path="/classes" element={<Classes />} />
          <Route path="/classes/:id" element={<ClassRoom />} />
          <Route path="/recordings" element={<Recordings />} />
          <Route path="/quizzes" element={<Quizzes />} />
          <Route path="/quizzes/:id" element={<QuizDetail />} />
          <Route path="/assignments" element={<Assignments />} />
          <Route path="/assignments/:id" element={<AssignmentDetail />} />
          <Route path="/exams" element={<Exams />} />
          <Route path="/exams/:id" element={<ExamDetail />} />

          <Route element={<FeesAllowed />}>
            <Route path="/fees" element={<Fees />} />
            <Route path="/fees/:id" element={<FeeDetail />} />
          </Route>

          <Route element={<AdminOnly />}>
            <Route path="/admin/users" element={<AdminUsers />} />
            <Route path="/fees/new" element={<FeeForm />} />
            <Route path="/fees/generate" element={<FeesGenerate />} />
            <Route path="/fees/:id/edit" element={<FeeForm />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
