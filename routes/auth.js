const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const router = express.Router();

router.get('/register', async (req, res, next) => {
  try {
    const [programs] = await pool.execute("SELECT id, name FROM programs WHERE status='active' ORDER BY name");
    res.render('auth/register', { title: 'Student registration', programs });
  } catch (e) { next(e); }
});

router.post('/register', async (req, res, next) => {
  try {
    const { full_name, registration_number, email, gender, program_id, password, confirm_password } = req.body;
    if (!full_name || !registration_number || !email || !gender || !program_id || !password) {
      req.flash('error', 'Please complete all required fields.');
      return res.redirect('/register');
    }
    if (password.length < 8 || password !== confirm_password) {
      req.flash('error', 'Passwords must match and contain at least 8 characters.');
      return res.redirect('/register');
    }
    const [program] = await pool.execute("SELECT id FROM programs WHERE id=? AND status='active'", [program_id]);
    if (!program.length) {
      req.flash('error', 'Please select a valid active program.');
      return res.redirect('/register');
    }
    const hash = await bcrypt.hash(password, 12);
    await pool.execute(
      "INSERT INTO users (role, registration_number, full_name, email, gender, password_hash, program_id) VALUES ('student', ?, ?, ?, ?, ?, ?)",
      [registration_number.trim(), full_name.trim(), email.trim().toLowerCase(), gender, hash, program_id]
    );
    req.flash('success', 'Registration successful. You can now log in.');
    res.redirect('/login');
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      req.flash('error', 'Registration number or email is already registered.');
      return res.redirect('/register');
    }
    next(e);
  }
});

router.get('/login', (req, res) => res.render('auth/login', { title: 'Login' }));

router.post('/login', async (req, res, next) => {
  try {
    const { identity, password } = req.body;
    if (!identity || !password) {
      req.flash('error', 'Enter your username/registration number and password.');
      return res.redirect('/login');
    }
    const [rows] = await pool.execute(
      `SELECT id, role, registration_number, username, full_name, email, password_hash, status
       FROM users WHERE registration_number=? OR username=? OR email=? LIMIT 1`,
      [identity.trim(), identity.trim(), identity.trim().toLowerCase()]
    );
    if (!rows.length || rows[0].status !== 'active' ||
        !(await bcrypt.compare(password, rows[0].password_hash))) {
      req.flash('error', 'Invalid login details or inactive account.');
      return res.redirect('/login');
    }
    const user = rows[0];
    req.session.user = {
      id: user.id, role: user.role, full_name: user.full_name,
      username: user.username, registration_number: user.registration_number,
      email: user.email
    };
    await pool.execute('UPDATE users SET last_login=NOW() WHERE id=?', [user.id]);
    req.flash('success', `Welcome, ${user.full_name}.`);
    res.redirect('/dashboard');
  } catch (e) { next(e); }
});

router.post('/logout', (req, res, next) => {
  req.session.destroy(err => {
    if (err) return next(err);
    res.clearCookie('rp_fyp.sid');
    res.redirect('/login');
  });
});

module.exports = router;
