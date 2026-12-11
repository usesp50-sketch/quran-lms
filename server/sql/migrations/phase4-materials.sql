-- ============ CLASS TEACHING PDFs ============
-- Teachers upload a PDF for a class (Quran page, lesson book, worksheet) and
-- the class follows the page the teacher is on. Stored files live in the media
-- driver (local disk, Vercel Blob or Cloudinary), only metadata is in MySQL.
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
