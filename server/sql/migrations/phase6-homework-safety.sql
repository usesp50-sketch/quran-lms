-- ============ PDF MARKS + PDF HOMEWORK ============
-- Teacher highlights and pen notes drawn on a class PDF page. Coordinates are
-- normalised 0..1 so they line up on any screen size.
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

-- ============ CLASS SAFETY / ABUSIVE WORD DETECTION ============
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
