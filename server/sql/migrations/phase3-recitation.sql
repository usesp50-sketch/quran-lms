-- Phase 3: Quran recitation checking with a page image and line highlights.
-- A teacher attaches a rendered Quran page (image + line boxes). The student's
-- device listens to the recitation, and the shared live state lets the teacher
-- follow the highlighted line and see wrong-line alerts.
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
