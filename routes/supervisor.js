
const express = require('express');
const pool = require('../config/db');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireRole('supervisor'));

// ==========================================
// SUPERVISOR DASHBOARD
// ==========================================
router.get('/', async (req, res, next) => {
  try {
    const [projects] = await pool.execute(
      `SELECT p.id, p.title, p.status,
              u.full_name AS student_name,
              u.registration_number
       FROM projects p
       JOIN users u ON u.id = p.student_id
       WHERE p.supervisor_id = ?
       ORDER BY p.updated_at DESC`,
      [req.session.user.id]
    );

    res.render('supervisor/dashboard', {
      title: 'Supervisor dashboard',
      projects
    });
  } catch (e) {
    next(e);
  }
});

// ==========================================
// VIEW PROJECT DETAILS AND FEEDBACK
// ==========================================
router.get('/projects/:id', async (req, res, next) => {
  try {
    const projectId = req.params.id;

    const [projects] = await pool.execute(
      `SELECT p.*,
              u.full_name AS student_name,
              u.registration_number,
              u.email AS student_email,
              pr.name AS program_name
       FROM projects p
       JOIN users u ON u.id = p.student_id
       LEFT JOIN programs pr ON pr.id = p.program_id
       WHERE p.id = ? AND p.supervisor_id = ?
       LIMIT 1`,
      [projectId, req.session.user.id]
    );

    if (!projects.length) {
      return res.status(404).render('error', {
        title: 'Project not found',
        message: 'This project does not exist or is not assigned to your account.'
      });
    }

    const [feedback] = await pool.execute(
      `SELECT f.*, u.full_name AS supervisor_name
       FROM feedback f
       JOIN users u ON u.id = f.user_id
       WHERE f.project_id = ?
       ORDER BY f.created_at DESC`,
      [projectId]
    );

    res.render('supervisor/project-details', {
      title: 'Project details',
      project: projects[0],
      feedback,
      query: req.query,
      user: req.session.user
    });
  } catch (e) {
    next(e);
  }
});

// ==========================================
// SUBMIT FEEDBACK
// ==========================================
router.post('/projects/:id/feedback', async (req, res, next) => {
  try {
    const projectId = req.params.id;
    const message = (req.body.message || '').trim();
    const progress = Number(req.body.progress_percent);

    if (!message) {
      return res.redirect(`/supervisor/projects/${projectId}?error=message`);
    }

    if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
      return res.redirect(`/supervisor/projects/${projectId}?error=progress`);
    }

    const [projects] = await pool.execute(
      `SELECT id FROM projects
       WHERE id = ? AND supervisor_id = ?
       LIMIT 1`,
      [projectId, req.session.user.id]
    );

    if (!projects.length) {
      return res.status(403).send('You are not assigned to this project.');
    }

    await pool.execute(
      `INSERT INTO feedback
       (project_id, user_id, message, progress_percent, created_at)
       VALUES (?, ?, ?, ?, NOW())`,
      [projectId, req.session.user.id, message, progress]
    );

    res.redirect(`/supervisor/projects/${projectId}?success=feedback`);
  } catch (e) {
    next(e);
  }
});

// ==========================================
// UPDATE OWN FEEDBACK
// ==========================================
router.post(
  '/projects/:projectId/feedback/:feedbackId/update',
  async (req, res, next) => {
    try {
      const { projectId, feedbackId } = req.params;
      const message = (req.body.message || '').trim();
      const progress = Number(req.body.progress_percent);

      if (!message) {
        return res.redirect(`/supervisor/projects/${projectId}?error=message`);
      }

      if (!Number.isInteger(progress) || progress < 0 || progress > 100) {
        return res.redirect(`/supervisor/projects/${projectId}?error=progress`);
      }

      const [result] = await pool.execute(
        `UPDATE feedback f
         JOIN projects p ON p.id = f.project_id
         SET f.message = ?, f.progress_percent = ?
         WHERE f.id = ?
           AND f.project_id = ?
           AND f.user_id = ?
           AND p.supervisor_id = ?`,
        [
          message,
          progress,
          feedbackId,
          projectId,
          req.session.user.id,
          req.session.user.id
        ]
      );

      if (!result.affectedRows) {
        return res.redirect(`/supervisor/projects/${projectId}?error=update`);
      }

      res.redirect(`/supervisor/projects/${projectId}?success=updated`);
    } catch (e) {
      next(e);
    }
  }
);

// ==========================================
// DELETE OWN FEEDBACK
// ==========================================
router.post(
  '/projects/:projectId/feedback/:feedbackId/delete',
  async (req, res, next) => {
    try {
      const { projectId, feedbackId } = req.params;

      const [result] = await pool.execute(
        `DELETE f FROM feedback f
         JOIN projects p ON p.id = f.project_id
         WHERE f.id = ?
           AND f.project_id = ?
           AND f.user_id = ?
           AND p.supervisor_id = ?`,
        [
          feedbackId,
          projectId,
          req.session.user.id,
          req.session.user.id
        ]
      );

      if (!result.affectedRows) {
        return res.redirect(`/supervisor/projects/${projectId}?error=delete`);
      }

      res.redirect(`/supervisor/projects/${projectId}?success=deleted`);
    } catch (e) {
      next(e);
    }
  }
);

// ==========================================
// MESSAGES INBOX AND ASSIGNED STUDENTS
// ==========================================
router.get('/messages', async (req, res, next) => {
  try {
    const supervisorId = req.session.user.id;

    // Get all students assigned to this supervisor
    const [students] = await pool.execute(
      `SELECT
          u.id AS student_id,
          u.full_name AS student_name,
          u.registration_number,
          GROUP_CONCAT(DISTINCT p.title SEPARATOR ', ') AS project_titles,
          MAX(m.created_at) AS last_message_at,
          SUM(
            CASE
              WHEN m.receiver_id = ?
                   AND m.sender_id = u.id
                   AND m.is_read = 0
              THEN 1
              ELSE 0
            END
          ) AS unread_count
       FROM projects p
       JOIN users u ON u.id = p.student_id
       LEFT JOIN messages m
         ON (m.sender_id = u.id AND m.receiver_id = ?)
         OR (m.sender_id = ? AND m.receiver_id = u.id)
       WHERE p.supervisor_id = ?
       GROUP BY u.id, u.full_name, u.registration_number
       ORDER BY last_message_at DESC, u.full_name ASC`,
      [supervisorId, supervisorId, supervisorId, supervisorId]
    );

    // Get received messages
    const [messages] = await pool.execute(
      `SELECT m.*,
              u.full_name AS other_user_name,
              u.role AS other_user_role
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.receiver_id = ?
       ORDER BY m.created_at DESC`,
      [supervisorId]
    );

    res.render('supervisor/messages', {
      title: 'Messages',
      messages,
      students,
      user: req.session.user,
      query: req.query
    });
  } catch (e) {
    next(e);
  }
});

// ==========================================
// VIEW CONVERSATION WITH A STUDENT
// ==========================================
router.get('/messages/:studentId', async (req, res, next) => {
  try {
    const studentId = req.params.studentId;
    const supervisorId = req.session.user.id;

    const [projects] = await pool.execute(
      `SELECT p.id, p.title,
              u.id AS student_id,
              u.full_name AS student_name,
              u.registration_number
       FROM projects p
       JOIN users u ON u.id = p.student_id
       WHERE p.student_id = ?
         AND p.supervisor_id = ?
       LIMIT 1`,
      [studentId, supervisorId]
    );

    if (!projects.length) {
      return res.status(403).send('This student is not assigned to you.');
    }

    const [messages] = await pool.execute(
      `SELECT m.*, u.full_name AS sender_name
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE
         (m.sender_id = ? AND m.receiver_id = ?)
         OR
         (m.sender_id = ? AND m.receiver_id = ?)
       ORDER BY m.created_at ASC`,
      [supervisorId, studentId, studentId, supervisorId]
    );

    // Mark messages from this student as read
    await pool.execute(
      `UPDATE messages
       SET is_read = 1
       WHERE sender_id = ?
         AND receiver_id = ?`,
      [studentId, supervisorId]
    );

    res.render('supervisor/conversation', {
      title: 'Conversation',
      student: projects[0],
      messages,
      user: req.session.user,
      query: req.query
    });
  } catch (e) {
    next(e);
  }
});

// ==========================================
// SEND MESSAGE TO STUDENT
// ==========================================
router.post('/messages/:studentId', async (req, res, next) => {
  try {
    const studentId = req.params.studentId;
    const supervisorId = req.session.user.id;
    const message = (req.body.message || '').trim();

    if (!message) {
      return res.redirect(`/supervisor/messages/${studentId}?error=message`);
    }

    // Verify student is assigned to this supervisor
    const [projects] = await pool.execute(
      `SELECT id FROM projects
       WHERE student_id = ?
         AND supervisor_id = ?
       LIMIT 1`,
      [studentId, supervisorId]
    );

    if (!projects.length) {
      return res.status(403).send('This student is not assigned to you.');
    }

    // Save message in database
    const [result] = await pool.execute(
      `INSERT INTO messages
       (sender_id, receiver_id, message, is_read, created_at)
       VALUES (?, ?, ?, 0, NOW())`,
      [supervisorId, studentId, message]
    );

    // Retrieve saved message
    const [savedMessages] = await pool.execute(
      `SELECT m.*, u.full_name AS sender_name
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.id = ?
       LIMIT 1`,
      [result.insertId]
    );

    // Send instantly to the student's private Socket.IO room
    const io = req.app.get('io');

    if (io && savedMessages.length) {
      io.to(`user:${studentId}`).emit(
        'chat:new-message',
        savedMessages[0]
      );
    }

    res.redirect(`/supervisor/messages/${studentId}?success=sent`);
  } catch (e) {
    next(e);
  }
});

module.exports = router;
