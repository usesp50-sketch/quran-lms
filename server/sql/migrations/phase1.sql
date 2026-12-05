-- Phase 1: fixed 30-minute classes, reschedule requests, teacher panels.
-- Safe to run more than once.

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

-- New classes are always 30 minutes. Existing longer classes keep their length.
ALTER TABLE classes MODIFY duration_min INT NOT NULL DEFAULT 30;
