
const express = require('express');
const pool = require('../config/db');
const bcrypt = require('bcryptjs');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireRole('admin'));

// ==========================================
// ADMIN DASHBOARD
// ==========================================
router.get('/', async (req, res, next) => {
  try {
    const [[users]] = await pool.query(
      'SELECT COUNT(*) AS total FROM users'
    );

    const [[projects]] = await pool.query(
      'SELECT COUNT(*) AS total FROM projects'
    );

    const [[pending]] = await pool.query(
      "SELECT COUNT(*) AS total FROM projects WHERE status='pending'"
    );

    const [programs] = await pool.query(
      'SELECT * FROM programs ORDER BY name'
    );

    const [recent] = await pool.query(
      `SELECT p.id, p.title, p.status,
              u.full_name AS student_name
       FROM projects p
       JOIN users u ON u.id = p.student_id
       ORDER BY p.created_at DESC
       LIMIT 8`
    );

    res.render('admin/dashboard', {
      title: 'Admin dashboard',
      stats: {
        users: users.total,
        projects: projects.total,
        pending: pending.total
      },
      programs,
      recent
    });
  } catch (e) {
    next(e);
  }
});

// ==========================================
// MANAGE PROGRAMS
// ==========================================
router.post('/programs', async (req, res, next) => {
  try {
    const { name, description } = req.body;

    if (!name || !name.trim()) {
      req.flash('error', 'Program name is required.');
      return res.redirect('/admin');
    }

    await pool.execute(
      'INSERT INTO programs(name, description) VALUES(?, ?)',
      [name.trim(), description || null]
    );

    req.flash('success', 'Program added.');
    res.redirect('/admin');

  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      req.flash('error', 'That program already exists.');
      return res.redirect('/admin');
    }

    next(e);
  }
});

router.post('/programs/:id/status', async (req, res, next) => {
  try {
    const status =
      req.body.status === 'active' ? 'active' : 'inactive';

    const [result] = await pool.execute(
      'UPDATE programs SET status = ? WHERE id = ?',
      [status, req.params.id]
    );

    req.flash(
      result.affectedRows ? 'success' : 'error',
      result.affectedRows
        ? 'Program status updated.'
        : 'Program was not found.'
    );

    res.redirect('/admin');

  } catch (e) {
    next(e);
  }
});

// ==========================================
// MANAGE USERS - STUDENTS ONLY
// ==========================================
router.get('/users', async (req, res, next) => {
  try {
    const [users] = await pool.query(
      `SELECT
          u.id,
          u.full_name,
          u.email,
          u.role,
          u.status,
          u.registration_number,
          u.username,
          u.program_id,
          p.name AS program_name
       FROM users u
       LEFT JOIN programs p ON p.id = u.program_id
       WHERE u.role = 'student'
       ORDER BY u.created_at DESC`
    );

    const [programs] = await pool.query(
      'SELECT id, name FROM programs ORDER BY name'
    );

    res.render('admin/users', {
      title: 'Manage users',
      users,
      programs,
      currentUser: req.session.user
    });

  } catch (e) {
    next(e);
  }
});

// ==========================================
// UPDATE STUDENT
// ==========================================
router.post('/users/:id/update', async (req, res, next) => {
  try {
    const userId = Number(req.params.id);

    const fullName = (req.body.full_name || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const username = (req.body.username || '').trim() || null;

    const registrationNumber =
      (req.body.registration_number || '').trim() || null;

    const programId = req.body.program_id || null;
    const status = req.body.status;

    const allowedStatuses = ['active', 'inactive'];

    if (
      !Number.isInteger(userId) ||
      userId < 1 ||
      !fullName ||
      !email ||
      !allowedStatuses.includes(status)
    ) {
      req.flash('error', 'Please provide valid student information.');
      return res.redirect('/admin/users');
    }

    // Confirm that the account is a student
    const [existingUser] = await pool.execute(
      `SELECT id
       FROM users
       WHERE id = ? AND role = 'student'`,
      [userId]
    );

    if (!existingUser.length) {
      req.flash('error', 'Student was not found.');
      return res.redirect('/admin/users');
    }

    // Validate selected program
    if (programId) {
      const [program] = await pool.execute(
        'SELECT id FROM programs WHERE id = ?',
        [programId]
      );

      if (!program.length) {
        req.flash('error', 'Selected program does not exist.');
        return res.redirect('/admin/users');
      }
    }

    await pool.execute(
      `UPDATE users
       SET full_name = ?,
           email = ?,
           username = ?,
           registration_number = ?,
           program_id = ?,
           status = ?
       WHERE id = ? AND role = 'student'`,
      [
        fullName,
        email,
        username,
        registrationNumber,
        programId,
        status,
        userId
      ]
    );

    req.flash('success', 'Student updated successfully.');
    res.redirect('/admin/users');

  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      req.flash(
        'error',
        'Email, username or registration number already exists.'
      );
      return res.redirect('/admin/users');
    }

    next(e);
  }
});

// ==========================================
// DELETE STUDENT
// ==========================================
router.post('/users/:id/delete', async (req, res, next) => {
  try {
    const userId = Number(req.params.id);

    if (!Number.isInteger(userId) || userId < 1) {
      req.flash('error', 'Invalid student.');
      return res.redirect('/admin/users');
    }

    // Confirm that the account is a student
    const [users] = await pool.execute(
      `SELECT id
       FROM users
       WHERE id = ? AND role = 'student'`,
      [userId]
    );

    if (!users.length) {
      req.flash('error', 'Student was not found.');
      return res.redirect('/admin/users');
    }

    // Check project history
    const [[projects]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM projects
       WHERE student_id = ? OR supervisor_id = ?`,
      [userId, userId]
    );

    // Check messages
    const [[messages]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM messages
       WHERE sender_id = ? OR receiver_id = ?`,
      [userId, userId]
    );

    // Check feedback
    const [[feedback]] = await pool.execute(
      'SELECT COUNT(*) AS total FROM feedback WHERE user_id = ?',
      [userId]
    );

    if (
      Number(projects.total) > 0 ||
      Number(messages.total) > 0 ||
      Number(feedback.total) > 0
    ) {
      req.flash(
        'error',
        'This student has records in the system. Deactivate the account instead of deleting it.'
      );
      return res.redirect('/admin/users');
    }

    await pool.execute(
      "DELETE FROM users WHERE id = ? AND role = 'student'",
      [userId]
    );

    req.flash('success', 'Student deleted successfully.');
    res.redirect('/admin/users');

  } catch (e) {
    if (e.code === 'ER_ROW_IS_REFERENCED_2') {
      req.flash(
        'error',
        'This student is linked to other records. Deactivate the account instead.'
      );
      return res.redirect('/admin/users');
    }

    next(e);
  }
});

// ==========================================
// VIEW SUPERVISORS
// ==========================================
router.get('/supervisors', async (req, res, next) => {
  try {
    const search = (req.query.search || '').trim();

    const [programs] = await pool.query(
      `SELECT id, name
       FROM programs
       WHERE status = 'active'
       ORDER BY name`
    );

    let sql = `
      SELECT
        u.id,
        u.full_name,
        u.username,
        u.email,
        u.status,
        u.program_id,
        u.created_at,
        p.name AS program_name
      FROM users u
      LEFT JOIN programs p ON p.id = u.program_id
      WHERE u.role = 'supervisor'
    `;

    const params = [];

    if (search) {
      sql += ` AND (
        u.full_name LIKE ?
        OR u.username LIKE ?
        OR u.email LIKE ?
        OR p.name LIKE ?
      )`;

      const term = `%${search}%`;
      params.push(term, term, term, term);
    }

    sql += ' ORDER BY u.created_at DESC';

    const [supervisors] = await pool.execute(sql, params);

    res.render('admin/supervisors', {
      title: 'Manage Supervisors',
      supervisors,
      programs,
      search
    });

  } catch (e) {
    next(e);
  }
});

// ==========================================
// CREATE SUPERVISOR
// ==========================================
router.post('/supervisors', async (req, res, next) => {
  try {
    const fullName = (req.body.full_name || '').trim();
    const username = (req.body.username || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';
    const programId = req.body.program_id || null;

    if (!fullName || !username || !email || !password) {
      req.flash('error', 'Please fill in all required fields.');
      return res.redirect('/admin/supervisors');
    }

    if (password.length < 8) {
      req.flash(
        'error',
        'Password must contain at least 8 characters.'
      );
      return res.redirect('/admin/supervisors');
    }

    const [program] = programId
      ? await pool.execute(
          `SELECT id
           FROM programs
           WHERE id = ? AND status = 'active'`,
          [programId]
        )
      : [[]];

    if (programId && !program.length) {
      req.flash('error', 'Please select a valid active program.');
      return res.redirect('/admin/supervisors');
    }

    const hash = await bcrypt.hash(password, 12);

    await pool.execute(
      `INSERT INTO users
       (role, username, full_name, email, password_hash, program_id, status)
       VALUES ('supervisor', ?, ?, ?, ?, ?, 'active')`,
      [username, fullName, email, hash, programId]
    );

    req.flash('success', 'Supervisor account created successfully.');
    res.redirect('/admin/supervisors');

  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      req.flash(
        'error',
        'Username or email already exists. Please use different details.'
      );
      return res.redirect('/admin/supervisors');
    }

    next(e);
  }
});

// ==========================================
// ACTIVATE / DEACTIVATE SUPERVISOR
// ==========================================
router.post('/supervisors/:id/status', async (req, res, next) => {
  try {
    const status =
      req.body.status === 'active' ? 'active' : 'inactive';

    const [result] = await pool.execute(
      `UPDATE users
       SET status = ?
       WHERE id = ? AND role = 'supervisor'`,
      [status, req.params.id]
    );

    if (!result.affectedRows) {
      req.flash('error', 'Supervisor was not found.');
      return res.redirect('/admin/supervisors');
    }

    req.flash('success', 'Supervisor status updated.');
    res.redirect('/admin/supervisors');

  } catch (e) {
    next(e);
  }
});

// ==========================================
// MANAGE PROJECTS
// ==========================================
router.get('/projects', async (req, res, next) => {
  try {
    const [projects] = await pool.query(
      `SELECT
          p.*,
          u.full_name AS student_name,
          s.full_name AS supervisor_name
       FROM projects p
       JOIN users u ON u.id = p.student_id
       LEFT JOIN users s ON s.id = p.supervisor_id
       ORDER BY p.created_at DESC`
    );

    const [supervisors] = await pool.query(
      `SELECT id, full_name
       FROM users
       WHERE role = 'supervisor'
       AND status = 'active'
       ORDER BY full_name`
    );

    res.render('admin/projects', {
      title: 'Manage projects',
      projects,
      supervisors
    });

  } catch (e) {
    next(e);
  }
});

// ==========================================
// ASSIGN SUPERVISOR
// ==========================================
router.post('/projects/:id/assign', async (req, res, next) => {
  try {
    const supervisorId = req.body.supervisor_id || null;

    if (supervisorId) {
      const [supervisor] = await pool.execute(
        `SELECT id
         FROM users
         WHERE id = ?
         AND role = 'supervisor'
         AND status = 'active'`,
        [supervisorId]
      );

      if (!supervisor.length) {
        req.flash(
          'error',
          'Selected supervisor is invalid or inactive.'
        );
        return res.redirect('/admin/projects');
      }
    }

    const [result] = await pool.execute(
      'UPDATE projects SET supervisor_id = ? WHERE id = ?',
      [supervisorId, req.params.id]
    );

    if (!result.affectedRows) {
      req.flash('error', 'Project was not found.');
      return res.redirect('/admin/projects');
    }

    req.flash('success', 'Supervisor assignment updated.');
    res.redirect('/admin/projects');

  } catch (e) {
    next(e);
  }
});

// ==========================================
// APPROVE / REJECT / REQUEST REVISION
// ==========================================
router.post('/projects/:id/status', async (req, res, next) => {
  try {
    const projectId = req.params.id;
    const status = req.body.status;

    const allowedStatuses = [
      'approved',
      'rejected',
      'revision'
    ];

    if (!allowedStatuses.includes(status)) {
      req.flash('error', 'Invalid project status.');
      return res.redirect('/admin/projects');
    }

    const [projects] = await pool.execute(
      'SELECT id, status FROM projects WHERE id = ?',
      [projectId]
    );

    if (!projects.length) {
      req.flash('error', 'Project not found.');
      return res.redirect('/admin/projects');
    }

    await pool.execute(
      'UPDATE projects SET status = ? WHERE id = ?',
      [status, projectId]
    );

    const messages = {
      approved: 'Project approved successfully.',
      rejected: 'Project rejected.',
      revision: 'Project returned to student for revision.'
    };

    req.flash('success', messages[status]);
    res.redirect('/admin/projects');

  } catch (e) {
    next(e);
  }
});


// ==========================================
// UPDATE SUPERVISOR
// ==========================================
router.post('/supervisors/:id/update', async (req, res, next) => {
  try {
    const supervisorId = Number(req.params.id);

    const fullName = (req.body.full_name || '').trim();
    const username = (req.body.username || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const programId = req.body.program_id || null;

    if (
      !Number.isInteger(supervisorId) ||
      supervisorId < 1 ||
      !fullName ||
      !username ||
      !email
    ) {
      req.flash('error', 'Please provide valid supervisor information.');
      return res.redirect('/admin/supervisors');
    }

    const [existing] = await pool.execute(
      `SELECT id
       FROM users
       WHERE id = ? AND role = 'supervisor'`,
      [supervisorId]
    );

    if (!existing.length) {
      req.flash('error', 'Supervisor was not found.');
      return res.redirect('/admin/supervisors');
    }

    if (programId) {
      const [program] = await pool.execute(
        `SELECT id
         FROM programs
         WHERE id = ? AND status = 'active'`,
        [programId]
      );

      if (!program.length) {
        req.flash('error', 'Please select a valid active program.');
        return res.redirect('/admin/supervisors');
      }
    }

    await pool.execute(
      `UPDATE users
       SET full_name = ?,
           username = ?,
           email = ?,
           program_id = ?
       WHERE id = ? AND role = 'supervisor'`,
      [fullName, username, email, programId, supervisorId]
    );

    req.flash('success', 'Supervisor updated successfully.');
    res.redirect('/admin/supervisors');

  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') {
      req.flash(
        'error',
        'Username or email already exists. Please use different details.'
      );
      return res.redirect('/admin/supervisors');
    }

    next(e);
  }
});

// ==========================================
// DELETE SUPERVISOR
// ==========================================
router.post('/supervisors/:id/delete', async (req, res, next) => {
  try {
    const supervisorId = Number(req.params.id);

    if (!Number.isInteger(supervisorId) || supervisorId < 1) {
      req.flash('error', 'Invalid supervisor.');
      return res.redirect('/admin/supervisors');
    }

    const [supervisors] = await pool.execute(
      `SELECT id
       FROM users
       WHERE id = ? AND role = 'supervisor'`,
      [supervisorId]
    );

    if (!supervisors.length) {
      req.flash('error', 'Supervisor was not found.');
      return res.redirect('/admin/supervisors');
    }

    // Check projects assigned to this supervisor
    const [[projects]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM projects
       WHERE supervisor_id = ?`,
      [supervisorId]
    );

    // Check sent or received messages
    const [[messages]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM messages
       WHERE sender_id = ? OR receiver_id = ?`,
      [supervisorId, supervisorId]
    );

    // Check feedback written by this supervisor
    const [[feedback]] = await pool.execute(
      `SELECT COUNT(*) AS total
       FROM feedback
       WHERE user_id = ?`,
      [supervisorId]
    );

    if (
      Number(projects.total) > 0 ||
      Number(messages.total) > 0 ||
      Number(feedback.total) > 0
    ) {
      req.flash(
        'error',
        'This supervisor has project, message or feedback records. Deactivate the account instead of deleting it.'
      );
      return res.redirect('/admin/supervisors');
    }

    await pool.execute(
      `DELETE FROM users
       WHERE id = ? AND role = 'supervisor'`,
      [supervisorId]
    );

    req.flash('success', 'Supervisor deleted successfully.');
    res.redirect('/admin/supervisors');

  } catch (e) {
    if (e.code === 'ER_ROW_IS_REFERENCED_2') {
      req.flash(
        'error',
        'This supervisor is linked to other records. Deactivate the account instead.'
      );
      return res.redirect('/admin/supervisors');
    }

    next(e);
  }
});


// ==========================================
// EXPORT ROUTER
// ==========================================
module.exports = router;