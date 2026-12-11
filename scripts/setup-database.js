const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mysql = require('mysql2/promise');

async function main() {
  let db;
  try {
    db = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || ''
    });
    await db.query(`CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME || 'rp_musanze_fyp'}\`
      CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await db.changeUser({ database: process.env.DB_NAME || 'rp_musanze_fyp' });

    const statements = [
      `CREATE TABLE IF NOT EXISTS programs (
        id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(120) NOT NULL UNIQUE,
        description TEXT NULL, status ENUM('active','inactive') NOT NULL DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        role ENUM('student','supervisor','admin') NOT NULL,
        registration_number VARCHAR(40) NULL UNIQUE, username VARCHAR(60) NULL UNIQUE,
        full_name VARCHAR(120) NOT NULL, email VARCHAR(150) NOT NULL UNIQUE,
        gender ENUM('Male','Female','Other') NULL, password_hash VARCHAR(255) NOT NULL,
        program_id INT NULL, status ENUM('active','inactive') NOT NULL DEFAULT 'active',
        last_login DATETIME NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        CONSTRAINT fk_users_program FOREIGN KEY(program_id) REFERENCES programs(id) ON DELETE SET NULL) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS projects (
        id INT AUTO_INCREMENT PRIMARY KEY, student_id INT NOT NULL, supervisor_id INT NULL,
        program_id INT NULL, title VARCHAR(220) NOT NULL, abstract TEXT NOT NULL,
        problem_statement TEXT NOT NULL,
        status ENUM('pending','approved','rejected','revision','completed_recommended','completed') NOT NULL DEFAULT 'pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        FULLTEXT KEY ft_project_search(title,abstract,problem_statement),
        CONSTRAINT fk_project_student FOREIGN KEY(student_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_project_supervisor FOREIGN KEY(supervisor_id) REFERENCES users(id) ON DELETE SET NULL,
        CONSTRAINT fk_project_program FOREIGN KEY(program_id) REFERENCES programs(id) ON DELETE SET NULL) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS feedback (
        id INT AUTO_INCREMENT PRIMARY KEY, project_id INT NOT NULL, user_id INT NOT NULL,
        message TEXT NOT NULL, progress_percent TINYINT UNSIGNED DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_feedback_project FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
        CONSTRAINT fk_feedback_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS messages (
        id INT AUTO_INCREMENT PRIMARY KEY, sender_id INT NOT NULL, receiver_id INT NOT NULL,
        message TEXT NOT NULL, is_read TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_message_sender FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_message_receiver FOREIGN KEY(receiver_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS notifications (
        id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, title VARCHAR(160) NOT NULL,
        message TEXT NOT NULL, link VARCHAR(255) NULL, is_read TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_notification_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE) ENGINE=InnoDB`,
      `CREATE TABLE IF NOT EXISTS activity_logs (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, user_id INT NULL, action VARCHAR(100) NOT NULL,
        details TEXT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_activity_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL) ENGINE=InnoDB`
    ];

    for (const sql of statements) await db.query(sql);

    await db.query(`INSERT IGNORE INTO programs(name, description) VALUES
      ('Information Technology','Information Technology programme'),
      ('Software Development','Software Development programme'),
      ('Networking','Networking programme')`);

    console.log('Database, tables and default programs are ready.');
  } catch (err) {
    console.error('DATABASE SETUP FAILED:', err.message);
    process.exitCode = 1;
  } finally {
    if (db) await db.end();
  }
}
main();
