-- ============ LESSON FILES ============
-- Teacher uploads PDF notes, images or a video to a lesson. Students enrolled
-- in the course see and open the files; the lesson text and YouTube link stay.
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
