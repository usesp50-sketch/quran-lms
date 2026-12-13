CREATE DATABASE IF NOT EXISTS quran_lms CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE quran_lms;

-- ============ USERS & AUTH ============
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  phone VARCHAR(30) NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','teacher','student') NOT NULL DEFAULT 'student',
  status ENUM('pending','active','rejected') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- ============ COURSES & LESSONS ============
CREATE TABLE IF NOT EXISTS courses (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(180) NOT NULL,
  description TEXT NULL,
  teacher_id INT NULL,
  level ENUM('beginner','intermediate','advanced') NOT NULL DEFAULT 'beginner',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_course_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS lessons (
  id INT AUTO_INCREMENT PRIMARY KEY,
  course_id INT NOT NULL,
  title VARCHAR(180) NOT NULL,
  content MEDIUMTEXT NULL,
  video_url VARCHAR(500) NULL,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_lesson_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ ENROLLMENTS (admin approved) ============
CREATE TABLE IF NOT EXISTS enrollments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  course_id INT NOT NULL,
  status ENUM('pending','active','rejected') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_enrollment (student_id, course_id),
  CONSTRAINT fk_enroll_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_enroll_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ DAILY CLASS ASSIGNMENTS (teacher assigns a fixed slot) ============
-- A teacher assigns one student a course and a fixed daily time. The same slot
-- stays until the teacher edits or stops it. Every day the server creates that
-- day's class room automatically, rings both people and sends an in-app reminder.
CREATE TABLE IF NOT EXISTS class_assignments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  teacher_id INT NOT NULL,
  student_id INT NOT NULL,
  course_id INT NOT NULL,
  title VARCHAR(180) NOT NULL,
  start_time TIME NOT NULL,
  timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  duration_min INT NOT NULL DEFAULT 30,
  room_name VARCHAR(120) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_assignment_slot (teacher_id, student_id, course_id),
  KEY idx_assignment_teacher (teacher_id),
  KEY idx_assignment_student (student_id),
  CONSTRAINT fk_assignment_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_assignment_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_assignment_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ LIVE CLASSES (Jitsi) ============
CREATE TABLE IF NOT EXISTS classes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  course_id INT NULL,
  teacher_id INT NOT NULL,
  assignment_id INT NULL,
  student_id INT NULL,
  occurrence_date DATE NULL,
  title VARCHAR(180) NOT NULL,
  type ENUM('one_on_one','batch') NOT NULL DEFAULT 'batch',
  scheduled_at DATETIME NOT NULL,
  duration_min INT NOT NULL DEFAULT 30,
  room_name VARCHAR(120) NOT NULL,
  status ENUM('scheduled','live','ended','cancelled') NOT NULL DEFAULT 'scheduled',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_assignment_occurrence (assignment_id, occurrence_date),
  KEY idx_class_student (student_id),
  CONSTRAINT fk_class_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
  CONSTRAINT fk_class_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_class_assignment FOREIGN KEY (assignment_id) REFERENCES class_assignments(id) ON DELETE SET NULL,
  CONSTRAINT fk_class_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS attendance (
  id INT AUTO_INCREMENT PRIMARY KEY,
  class_id INT NOT NULL,
  student_id INT NOT NULL,
  status ENUM('present','absent','late','left_early') NOT NULL DEFAULT 'present',
  joined_at DATETIME NULL,
  UNIQUE KEY uq_attendance (class_id, student_id),
  CONSTRAINT fk_att_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_att_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ RECORDINGS (YouTube unlisted) ============
CREATE TABLE IF NOT EXISTS recordings (
  id INT AUTO_INCREMENT PRIMARY KEY,
  class_id INT NULL,
  course_id INT NULL,
  lesson_id INT NULL,
  title VARCHAR(180) NOT NULL,
  youtube_url VARCHAR(500) NULL,
  source ENUM('youtube','upload') NOT NULL DEFAULT 'youtube',
  file_url VARCHAR(500) NULL,
  public_id VARCHAR(255) NULL,
  file_size BIGINT NULL,
  mime_type VARCHAR(100) NULL,
  duration_min INT NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_rec_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL,
  CONSTRAINT fk_rec_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
  CONSTRAINT fk_rec_lesson FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE SET NULL,
  CONSTRAINT fk_rec_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============ ASSIGNMENTS & SUBMISSIONS (tilawat audio) ============
CREATE TABLE IF NOT EXISTS assignments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  course_id INT NOT NULL,
  title VARCHAR(180) NOT NULL,
  description TEXT NULL,
  due_date DATE NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_assign_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS submissions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  assignment_id INT NOT NULL,
  student_id INT NOT NULL,
  type ENUM('text','audio','video') NOT NULL DEFAULT 'text',
  text_answer TEXT NULL,
  file_path VARCHAR(500) NULL,
  public_id VARCHAR(255) NULL,
  marks DECIMAL(5,2) NULL,
  feedback TEXT NULL,
  graded_by INT NULL,
  submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  graded_at DATETIME NULL,
  UNIQUE KEY uq_submission (assignment_id, student_id),
  CONSTRAINT fk_sub_assign FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_sub_grader FOREIGN KEY (graded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============ QUIZZES (MCQ auto-graded) ============
CREATE TABLE IF NOT EXISTS quizzes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  course_id INT NOT NULL,
  title VARCHAR(180) NOT NULL,
  description TEXT NULL,
  time_limit_min INT NOT NULL DEFAULT 0,
  passing_score INT NOT NULL DEFAULT 50,
  is_published TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_quiz_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS quiz_questions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  quiz_id INT NOT NULL,
  question TEXT NOT NULL,
  options JSON NOT NULL,
  correct_index TINYINT NOT NULL,
  marks INT NOT NULL DEFAULT 1,
  CONSTRAINT fk_qq_quiz FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS quiz_attempts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  quiz_id INT NOT NULL,
  student_id INT NOT NULL,
  score DECIMAL(6,2) NOT NULL DEFAULT 0,
  answers JSON NULL,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submitted_at DATETIME NULL,
  CONSTRAINT fk_attempt_quiz FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
  CONSTRAINT fk_attempt_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ EXAMS & RESULTS ============
CREATE TABLE IF NOT EXISTS exams (
  id INT AUTO_INCREMENT PRIMARY KEY,
  course_id INT NOT NULL,
  title VARCHAR(180) NOT NULL,
  exam_date DATE NULL,
  total_marks INT NOT NULL DEFAULT 100,
  type ENUM('written','viva','tilawat') NOT NULL DEFAULT 'written',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_exam_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS exam_results (
  id INT AUTO_INCREMENT PRIMARY KEY,
  exam_id INT NOT NULL,
  student_id INT NOT NULL,
  marks DECIMAL(6,2) NOT NULL DEFAULT 0,
  grade VARCHAR(5) NULL,
  remarks TEXT NULL,
  graded_by INT NULL,
  graded_at DATETIME NULL,
  UNIQUE KEY uq_result (exam_id, student_id),
  CONSTRAINT fk_result_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE CASCADE,
  CONSTRAINT fk_result_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_result_grader FOREIGN KEY (graded_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============ FEES (manual records) ============
CREATE TABLE IF NOT EXISTS fee_invoices (
  id INT AUTO_INCREMENT PRIMARY KEY,
  student_id INT NOT NULL,
  period VARCHAR(7) NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  due_date DATE NULL,
  status ENUM('unpaid','partial','paid') NOT NULL DEFAULT 'unpaid',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invoice (student_id, period),
  CONSTRAINT fk_inv_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS fee_payments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  invoice_id INT NOT NULL,
  amount DECIMAL(10,2) NOT NULL,
  method ENUM('cash','bank','jazzcash','easypaisa','other') NOT NULL DEFAULT 'cash',
  paid_at DATE NOT NULL,
  received_by INT NULL,
  notes VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pay_invoice FOREIGN KEY (invoice_id) REFERENCES fee_invoices(id) ON DELETE CASCADE,
  CONSTRAINT fk_pay_receiver FOREIGN KEY (received_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============ CLASS RESCHEDULE REQUESTS (student asks, teacher accepts) ============
CREATE TABLE IF NOT EXISTS class_reschedule_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  class_id INT NOT NULL,
  student_id INT NOT NULL,
  requested_time DATETIME NOT NULL,
  reason VARCHAR(255) NULL,
  status ENUM('pending','accepted','rejected','cancelled') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  decided_at DATETIME NULL,
  decided_by INT NULL,
  KEY idx_reschedule_class (class_id),
  KEY idx_reschedule_status (status),
  CONSTRAINT fk_resched_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_resched_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_resched_decider FOREIGN KEY (decided_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============ IN-APP CHAT (teacher-led groups, teacher<->student direct) ============
CREATE TABLE IF NOT EXISTS conversations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  type ENUM('direct','group') NOT NULL DEFAULT 'group',
  title VARCHAR(120) NULL,
  created_by INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_conv_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id INT NOT NULL,
  user_id INT NOT NULL,
  role ENUM('admin','member') NOT NULL DEFAULT 'member',
  joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  last_read_at DATETIME NULL,
  PRIMARY KEY (conversation_id, user_id),
  KEY idx_cm_user (user_id),
  CONSTRAINT fk_cm_conv FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_cm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS messages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  conversation_id INT NOT NULL,
  sender_id INT NULL,
  kind ENUM('message','class_reminder') NOT NULL DEFAULT 'message',
  class_id INT NULL,
  body TEXT NULL,
  attachment_url VARCHAR(500) NULL,
  attachment_name VARCHAR(180) NULL,
  attachment_type VARCHAR(30) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_msg_conv (conversation_id, id),
  UNIQUE KEY uq_class_reminder (class_id, kind),
  CONSTRAINT fk_msg_conv FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_msg_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_msg_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ LESSON FILES ============
CREATE TABLE IF NOT EXISTS lesson_files (
  id INT AUTO_INCREMENT PRIMARY KEY,
  lesson_id INT NOT NULL,
  kind ENUM('pdf','image','video') NOT NULL DEFAULT 'pdf',
  title VARCHAR(160) NOT NULL,
  file_name VARCHAR(255) NULL,
  file_url VARCHAR(1000) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  file_size BIGINT NULL,
  storage_key VARCHAR(255) NULL,
  created_by INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lesson_files_lesson (lesson_id, id),
  CONSTRAINT fk_lesson_file_lesson FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
  CONSTRAINT fk_lesson_file_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- ============ QURAN RECITATION CHECKING ============
CREATE TABLE IF NOT EXISTS class_pages (
  id INT AUTO_INCREMENT PRIMARY KEY,
  class_id INT NOT NULL,
  page_no INT NOT NULL,
  image_data LONGTEXT NOT NULL,
  width INT NOT NULL,
  height INT NOT NULL,
  line_boxes JSON NOT NULL,
  created_by INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_class_page (class_id, page_no),
  KEY idx_class_pages_class (class_id),
  CONSTRAINT fk_class_page_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_class_page_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS class_recitation (
  class_id INT PRIMARY KEY,
  page_no INT NULL,
  line_index INT NULL,
  expected_index INT NULL,
  status ENUM('idle','listening','matched','wrong_line','paused') NOT NULL DEFAULT 'idle',
  transcript TEXT NULL,
  updated_by INT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_recitation_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_recitation_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

-- ============ CLASS TEACHING PDFs ============
CREATE TABLE IF NOT EXISTS class_materials (
  id INT AUTO_INCREMENT PRIMARY KEY,
  class_id INT NOT NULL,
  title VARCHAR(160) NOT NULL,
  file_name VARCHAR(255) NULL,
  file_url VARCHAR(1000) NOT NULL,
  mime_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
  file_size BIGINT NULL,
  storage_key VARCHAR(255) NULL,
  page_count INT NULL,
  created_by INT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_class_materials_class (class_id, id),
  CONSTRAINT fk_class_material_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_class_material_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS class_material_state (
  class_id INT PRIMARY KEY,
  material_id INT NULL,
  page_no INT NOT NULL DEFAULT 1,
  updated_by INT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_material_state_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_material_state_material FOREIGN KEY (material_id) REFERENCES class_materials(id) ON DELETE SET NULL,
  CONSTRAINT fk_material_state_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS recitation_events (
  id INT AUTO_INCREMENT PRIMARY KEY,
  class_id INT NOT NULL,
  student_id INT NULL,
  page_no INT NOT NULL,
  line_index INT NULL,
  expected_index INT NULL,
  heard_text VARCHAR(255) NULL,
  kind ENUM('matched','wrong_line') NOT NULL DEFAULT 'matched',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_recitation_events_class (class_id, id),
  CONSTRAINT fk_recitation_event_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_recitation_event_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS class_material_marks (
  material_id INT NOT NULL,
  page_no INT NOT NULL,
  marks JSON NOT NULL,
  updated_by INT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (material_id, page_no),
  CONSTRAINT fk_material_marks_material FOREIGN KEY (material_id) REFERENCES class_materials(id) ON DELETE CASCADE,
  CONSTRAINT fk_material_marks_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS homework (
  id INT AUTO_INCREMENT PRIMARY KEY,
  class_id INT NOT NULL,
  course_id INT NOT NULL,
  material_id INT NULL,
  teacher_id INT NOT NULL,
  title VARCHAR(160) NOT NULL,
  instructions TEXT NULL,
  pages VARCHAR(120) NULL,
  due_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_homework_class (class_id, id),
  KEY idx_homework_teacher (teacher_id, id),
  CONSTRAINT fk_homework_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_homework_course FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT fk_homework_material FOREIGN KEY (material_id) REFERENCES class_materials(id) ON DELETE SET NULL,
  CONSTRAINT fk_homework_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS homework_students (
  homework_id INT NOT NULL,
  student_id INT NOT NULL,
  status ENUM('assigned','submitted','reviewed') NOT NULL DEFAULT 'assigned',
  marks INT NULL,
  feedback TEXT NULL,
  submitted_at DATETIME NULL,
  reviewed_at DATETIME NULL,
  PRIMARY KEY (homework_id, student_id),
  KEY idx_homework_students_student (student_id, status),
  CONSTRAINT fk_homework_student_homework FOREIGN KEY (homework_id) REFERENCES homework(id) ON DELETE CASCADE,
  CONSTRAINT fk_homework_student_user FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS blocked_words (
  id INT AUTO_INCREMENT PRIMARY KEY,
  word VARCHAR(80) NOT NULL,
  normalized VARCHAR(80) NOT NULL,
  created_by INT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_blocked_word (normalized),
  CONSTRAINT fk_blocked_word_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS safety_alerts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  class_id INT NOT NULL,
  student_id INT NULL,
  teacher_id INT NULL,
  matched_word VARCHAR(80) NOT NULL,
  snippet VARCHAR(300) NULL,
  language VARCHAR(20) NULL,
  source VARCHAR(20) NOT NULL DEFAULT 'monitor',
  status ENUM('new','read') NOT NULL DEFAULT 'new',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  KEY idx_safety_class (class_id, id),
  KEY idx_safety_status (status, id),
  KEY idx_safety_student (student_id, id),
  CONSTRAINT fk_safety_class FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
  CONSTRAINT fk_safety_student FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_safety_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB;
