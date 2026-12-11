
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const bcrypt = require('bcryptjs');
const pool = require('../config/db');

async function main() {
  try {
    const username = process.env.ADMIN_USERNAME || 'admin';
    const email = process.env.ADMIN_EMAIL || 'admin@rpmusanze.ac.rw';
    const password = process.env.ADMIN_PASSWORD || 'Admin@12345';

    const hash = await bcrypt.hash(password, 12);

    const [existing] = await pool.execute(
      "SELECT id FROM users WHERE role = 'admin' AND (username = ? OR email = ?) LIMIT 1",
      [username, email]
    );

    if (existing.length) {
      await pool.execute(
        `UPDATE users
         SET username = ?, email = ?, password_hash = ?, status = 'active'
         WHERE id = ?`,
        [username, email, hash, existing[0].id]
      );

      console.log('Admin account updated successfully.');
    } else {
      await pool.execute(
        `INSERT INTO users
         (role, username, full_name, email, password_hash, status)
         VALUES ('admin', ?, 'System Administrator', ?, ?, 'active')`,
        [username, email, hash]
      );

      console.log('Admin account created successfully.');
    }

    console.log('Username:', username);
    console.log('Password:', password);
  } catch (err) {
    console.error('ADMIN SEED FAILED:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();