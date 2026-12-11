
const express = require('express');
const pool = require('../config/db');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireRole('student'));

// ==========================================
// HELPER: VALIDATE PROJECT ID
// ==========================================
function validProjectId(id) {
  return Number.isInteger(Number(id)) && Number(id) > 0;
}

// ==========================================
// HELPER: LOCAL SEMANTIC SIMILARITY
// ==========================================
const synonymGroups = [
  ['attendance', 'presence', 'rollcall', 'roll-call'],
  ['track', 'monitor', 'follow', 'observe'],
  ['student', 'learner', 'pupil'],
  ['teacher', 'lecturer', 'instructor', 'tutor'],
  ['manage', 'control', 'administer', 'organize'],
  ['record', 'register', 'save', 'store'],
  ['payment', 'pay', 'transaction', 'fee'],
  ['online', 'web', 'internet', 'digital'],
  ['booking', 'reservation', 'appointment'],
  ['hospital', 'clinic', 'healthcenter'],
  ['patient', 'sickperson'],
  ['farm', 'agriculture', 'farming'],
  ['market', 'marketplace', 'trading'],
  ['security', 'protection', 'safety'],
  ['report', 'reporting', 'analysis'],
  ['notification', 'alert', 'reminder'],
  ['library', 'bookstore', 'books'],
  ['employee', 'worker', 'staff'],
  ['customer', 'client', 'buyer'],
  ['delivery', 'shipping', 'dispatch'],
  ['inventory', 'stock', 'goods'],
  ['transport', 'transportation', 'vehicle'],
  ['crime', 'incident', 'offense'],
  ['complaint', 'grievance', 'issue']
];

const stopWords = new Set([
  'the', 'and', 'for', 'with', 'that', 'this',
  'from', 'are', 'was', 'were', 'will', 'have',
  'has', 'had', 'into', 'their', 'they', 'them',
  'your', 'you', 'our', 'can', 'could', 'should',
  'would', 'which', 'what', 'when', 'where',
  'how', 'why', 'using', 'use', 'used', 'project',
  'system', 'based', 'through', 'about', 'also',
  'its', 'than', 'then', 'there', 'these', 'those',
  'is', 'in', 'on', 'at', 'to', 'of', 'a', 'an',
  'by', 'as', 'or', 'be', 'it', 'we'
]);

function normalizeWord(word) {
  const cleaned = word.toLowerCase().replace(/[^a-z0-9]/g, '');

  for (const group of synonymGroups) {
    if (group.includes(cleaned)) {
      return group[0];
    }
  }

  return cleaned;
}

function tokenize(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .map(normalizeWord)
      .filter(word => word.length > 2 && !stopWords.has(word))
  );
}

function similarityScore(textA, textB) {
  const wordsA = tokenize(textA);
  const wordsB = tokenize(textB);

  if (!wordsA.size || !wordsB.size) {
    return 0;
  }

  let intersection = 0;

  for (const word of wordsA) {
    if (wordsB.has(word)) {
      intersection++;
    }
  }

  const union = new Set([...wordsA, ...wordsB]).size;

  return union ? (intersection / union) * 100 : 0;
}

// ==========================================
// HELPER: CALCULATE EACH FIELD SIMILARITY
// ==========================================
function calculateProjectSimilarity(newProject, existingProject) {
  const titleScore = similarityScore(
    newProject.title,
    existingProject.title
  );

  const abstractScore = similarityScore(
    newProject.abstract,
    existingProject.abstract
  );

  const problemScore = similarityScore(
    newProject.problem_statement,
    existingProject.problem_statement
  );

  // Title 15%, Abstract 35%, Problem Statement 50%.
  const overallScore =
    titleScore * 0.15 +
    abstractScore * 0.35 +
    problemScore * 0.50;

  return {
    titleSimilarity: Number(titleScore.toFixed(1)),
    abstractSimilarity: Number(abstractScore.toFixed(1)),
    problemSimilarity: Number(problemScore.toFixed(1)),
    similarity: Number(overallScore.toFixed(1)),

    matchedFields: [
      ...(titleScore > 0 ? ['Title'] : []),
      ...(abstractScore > 0 ? ['Abstract'] : []),
      ...(problemScore > 0 ? ['Problem Statement'] : [])
    ]
  };
}

// ==========================================
// HELPER: GET SIMILAR PROJECTS
// Checks ALL students, including current student
// Shows projects with similarity >= 1%
// ==========================================
async function findSimilarProjects(newProject) {
  const [existingProjects] = await pool.execute(
    `SELECT
       p.id,
       p.student_id,
       p.title,
       p.abstract,
       p.problem_statement,
       p.status,
       p.created_at,
       pr.name AS program_name,
       u.full_name AS student_name
     FROM projects p
     LEFT JOIN programs pr ON pr.id = p.program_id
     LEFT JOIN users u ON u.id = p.student_id
     ORDER BY p.created_at DESC`
  );

  return existingProjects
    .map(project => {
      const scores = calculateProjectSimilarity(
        newProject,
        project
      );

      return {
        id: project.id,
        title: project.title,
        program_name: project.program_name || 'Not assigned',
        status: project.status,
        student_name: project.student_name || 'Unknown student',
        created_at: project.created_at,

        similarity: scores.similarity,
        titleSimilarity: scores.titleSimilarity,
        abstractSimilarity: scores.abstractSimilarity,
        problemSimilarity: scores.problemSimilarity,
        matchedFields: scores.matchedFields
      };
    })
    .filter(project => project.similarity >= 1)
    .sort((a, b) => b.similarity - a.similarity);
}

// ==========================================
// STUDENT DASHBOARD
// URL: /student
// ==========================================
router.get('/', async (req, res, next) => {
  try {
    const [projects] = await pool.execute(
      `SELECT id, title, status, created_at
       FROM projects
       WHERE student_id = ?
       ORDER BY created_at DESC`,
      [req.session.user.id]
    );

    res.render('student/dashboard', {
      title: 'Student Dashboard',
      projects
    });
  } catch (error) {
    next(error);
  }
});

// ==========================================
// STUDENT: MY FEEDBACK
// URL: GET /student/feedback
// ==========================================
router.get('/feedback', async (req, res, next) => {
  try {
    const [feedback] = await pool.execute(
      `SELECT
         f.id,
         f.message,
         f.progress_percent,
         f.created_at,
         p.id AS project_id,
         p.title AS project_title,
         u.full_name AS supervisor_name
       FROM feedback f
       INNER JOIN projects p
         ON p.id = f.project_id
       LEFT JOIN users u
         ON u.id = f.user_id
       WHERE p.student_id = ?
       ORDER BY f.created_at DESC`,
      [req.session.user.id]
    );

    res.render('student/feedback', {
      title: 'My Feedback',
      feedback
    });
  } catch (error) {
    next(error);
  }
});

// ==========================================
// SUBMIT NEW PROJECT FORM
// URL: /student/projects/new
// ==========================================
router.get('/projects/new', (req, res) => {
  res.render('student/project-form', {
    title: 'Submit New Project'
  });
});

// ==========================================
// SUBMIT PROJECT
// URL: POST /student/projects
// ==========================================
router.post('/projects', async (req, res, next) => {
  try {
    const { title, abstract, problem_statement } = req.body;

    const newProject = {
      title: String(title || '').trim(),
      abstract: String(abstract || '').trim(),
      problem_statement: String(problem_statement || '').trim()
    };

    if (
      !newProject.title ||
      !newProject.abstract ||
      !newProject.problem_statement
    ) {
      return res.status(400).render('student/project-form', {
        title: 'Submit New Project',
        formError: 'Please complete all project fields.',
        oldInput: newProject,
        similarityMatches: [],
        similarityBlocked: false
      });
    }

    const [users] = await pool.execute(
      `SELECT program_id
       FROM users
       WHERE id = ? AND role = 'student'`,
      [req.session.user.id]
    );

    if (!users.length || !users[0].program_id) {
      req.flash(
        'error',
        'Your account is not assigned to a program.'
      );

      return res.redirect('/student/projects/new');
    }

    const matches = await findSimilarProjects(newProject);

    const highestSimilarity = matches.length
      ? matches[0].similarity
      : 0;

    if (highestSimilarity >= 80) {
      return res.status(200).render('student/project-form', {
        title: 'Submit New Project',
        formError:
          'Your project is highly similar to an existing project. You cannot submit it. Please review the matching projects and revise your proposal.',
        oldInput: newProject,
        similarityMatches: matches,
        similarityBlocked: true
      });
    }

    await pool.execute(
      `INSERT INTO projects
       (student_id, program_id, title, abstract, problem_statement)
       VALUES (?, ?, ?, ?, ?)`,
      [
        req.session.user.id,
        users[0].program_id,
        newProject.title,
        newProject.abstract,
        newProject.problem_statement
      ]
    );

    req.flash('success', 'Project proposal submitted successfully.');

    return res.redirect('/student/projects');
  } catch (error) {
    next(error);
  }
});

// ==========================================
// SEARCH EXISTING PROJECTS
// URL: /student/search?q=keyword
// Returns JSON
// ==========================================
router.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();

    if (q.length < 2) {
      return res.json([]);
    }

    const searchTerm = `%${q}%`;

    const [projects] = await pool.execute(
      `SELECT
         p.id,
         p.title,
         p.abstract,
         p.problem_statement,
         p.status,
         p.created_at,
         pr.name AS program_name,
         u.full_name AS student_name
       FROM projects p
       LEFT JOIN programs pr ON pr.id = p.program_id
       LEFT JOIN users u ON u.id = p.student_id
       WHERE
         p.title LIKE ?
         OR p.abstract LIKE ?
         OR p.problem_statement LIKE ?
       ORDER BY p.created_at DESC
       LIMIT 20`,
      [searchTerm, searchTerm, searchTerm]
    );

    return res.json(projects);
  } catch (error) {
    next(error);
  }
});

// ==========================================
// MY PROJECTS
// URL: /student/projects
// ==========================================
router.get('/projects', async (req, res, next) => {
  try {
    const [projects] = await pool.execute(
      `SELECT
         id,
         title,
         status,
         created_at
       FROM projects
       WHERE student_id = ?
       ORDER BY created_at DESC`,
      [req.session.user.id]
    );

    res.render('student/projects', {
      title: 'My Projects',
      projects
    });
  } catch (error) {
    next(error);
  }
});

// ==========================================
// VIEW PROJECT DETAILS
// URL: /student/projects/:id
// ==========================================
router.get('/projects/:id', async (req, res, next) => {
  try {
    if (!validProjectId(req.params.id)) {
      req.flash('error', 'Invalid project ID.');
      return res.redirect('/student/projects');
    }

    const [projects] = await pool.execute(
      `SELECT
         p.*,
         pr.name AS program_name
       FROM projects p
       LEFT JOIN programs pr ON pr.id = p.program_id
       WHERE p.id = ?
         AND p.student_id = ?`,
      [
        Number(req.params.id),
        req.session.user.id
      ]
    );

    if (!projects.length) {
      req.flash('error', 'Project not found.');
      return res.redirect('/student/projects');
    }

    res.render('student/project-details', {
      title: 'Project Details',
      project: projects[0]
    });
  } catch (error) {
    next(error);
  }
});

// ==========================================
// EDIT PROJECT FORM
// URL: /student/projects/:id/edit
// Only pending projects
// ==========================================
router.get('/projects/:id/edit', async (req, res, next) => {
  try {
    if (!validProjectId(req.params.id)) {
      req.flash('error', 'Invalid project ID.');
      return res.redirect('/student/projects');
    }

    const [projects] = await pool.execute(
      `SELECT *
       FROM projects
       WHERE id = ?
         AND student_id = ?`,
      [
        Number(req.params.id),
        req.session.user.id
      ]
    );

    if (!projects.length) {
      req.flash('error', 'Project not found.');
      return res.redirect('/student/projects');
    }

    if (projects[0].status !== 'pending') {
      req.flash(
        'error',
        'Only pending projects can be edited.'
      );

      return res.redirect('/student/projects');
    }

    res.render('student/project-edit', {
      title: 'Edit Project',
      project: projects[0]
    });
  } catch (error) {
    next(error);
  }
});

// ==========================================
// UPDATE PROJECT
// URL: POST /student/projects/:id/update
// ==========================================
router.post('/projects/:id/update', async (req, res, next) => {
  try {
    if (!validProjectId(req.params.id)) {
      req.flash('error', 'Invalid project ID.');
      return res.redirect('/student/projects');
    }

    const { title, abstract, problem_statement } = req.body;

    if (
      !title?.trim() ||
      !abstract?.trim() ||
      !problem_statement?.trim()
    ) {
      req.flash('error', 'Please complete all project fields.');

      return res.redirect(
        `/student/projects/${req.params.id}/edit`
      );
    }

    const [result] = await pool.execute(
      `UPDATE projects
       SET title = ?,
           abstract = ?,
           problem_statement = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?
         AND student_id = ?
         AND status = 'pending'`,
      [
        title.trim(),
        abstract.trim(),
        problem_statement.trim(),
        Number(req.params.id),
        req.session.user.id
      ]
    );

    if (!result.affectedRows) {
      req.flash(
        'error',
        'Project cannot be edited. It may not exist or may already be approved.'
      );

      return res.redirect('/student/projects');
    }

    req.flash('success', 'Project updated successfully.');

    return res.redirect(
      `/student/projects/${req.params.id}`
    );
  } catch (error) {
    next(error);
  }
});

// ==========================================
// DELETE PROJECT
// URL: POST /student/projects/:id/delete
// Only pending projects
// ==========================================
router.post('/projects/:id/delete', async (req, res, next) => {
  try {
    if (!validProjectId(req.params.id)) {
      req.flash('error', 'Invalid project ID.');
      return res.redirect('/student/projects');
    }

    const [result] = await pool.execute(
      `DELETE FROM projects
       WHERE id = ?
         AND student_id = ?
         AND status = 'pending'`,
      [
        Number(req.params.id),
        req.session.user.id
      ]
    );

    if (!result.affectedRows) {
      req.flash(
        'error',
        'Project cannot be deleted. It may not exist or may already be approved.'
      );

      return res.redirect('/student/projects');
    }

    req.flash('success', 'Project deleted successfully.');

    return res.redirect('/student/projects');
  } catch (error) {
    next(error);
  }
});

// ==========================================
// AUTOMATIC PROJECT SIMILARITY CHECKER
// URL: POST /student/check-similarity
// Returns JSON
// ==========================================
router.post('/check-similarity', async (req, res, next) => {
  try {
    const { title, abstract, problem_statement } = req.body;

    const newProject = {
      title: String(title || '').trim(),
      abstract: String(abstract || '').trim(),
      problem_statement: String(problem_statement || '').trim()
    };

    if (
      !newProject.title ||
      !newProject.abstract ||
      !newProject.problem_statement
    ) {
      return res.status(400).json({
        success: false,
        message: 'Complete all project fields.'
      });
    }

    const matches = await findSimilarProjects(newProject);

    const highestSimilarity = matches.length
      ? matches[0].similarity
      : 0;

    return res.json({
      success: true,
      matches,
      highestSimilarity,
      blocked: highestSimilarity >= 80
    });
  } catch (error) {
    next(error);
  }
});


// ==========================================
// STUDENT: MESSAGES INBOX
// URL: GET /student/messages
// ==========================================
router.get('/messages', async (req, res, next) => {
  try {
    const studentId = req.session.user.id;

    const [supervisors] = await pool.execute(
      `SELECT
         u.id AS supervisor_id,
         u.full_name AS supervisor_name,
         u.email AS supervisor_email,
         GROUP_CONCAT(DISTINCT p.title SEPARATOR ', ') AS project_titles,
         MAX(m.created_at) AS last_message_at,
         SUM(
           CASE
             WHEN m.receiver_id = ? AND m.is_read = 0 THEN 1
             ELSE 0
           END
         ) AS unread_count
       FROM projects p
       INNER JOIN users u
         ON u.id = p.supervisor_id
        AND u.role = 'supervisor'
       LEFT JOIN messages m
         ON (
           (m.sender_id = ? AND m.receiver_id = u.id)
           OR
           (m.sender_id = u.id AND m.receiver_id = ?)
         )
       WHERE p.student_id = ?
       GROUP BY u.id, u.full_name, u.email
       ORDER BY last_message_at DESC, u.full_name ASC`,
      [studentId, studentId, studentId, studentId]
    );

    res.render('student/messages', {
      title: 'My Messages',
      supervisors
    });

  } catch (error) {
    next(error);
  }
});


// ==========================================
// STUDENT: OPEN CONVERSATION
// URL: GET /student/messages/:supervisorId
// ==========================================
router.get('/messages/:supervisorId', async (req, res, next) => {
  try {
    const studentId = req.session.user.id;
    const supervisorId = Number(req.params.supervisorId);

    if (!Number.isInteger(supervisorId) || supervisorId <= 0) {
      req.flash('error', 'Invalid supervisor.');
      return res.redirect('/student/messages');
    }

    // Check whether this supervisor is assigned to the student
    const [supervisors] = await pool.execute(
      `SELECT DISTINCT
         u.id AS supervisor_id,
         u.full_name AS supervisor_name,
         u.email AS supervisor_email
       FROM projects p
       INNER JOIN users u ON u.id = p.supervisor_id
       WHERE p.student_id = ?
         AND u.id = ?
         AND u.role = 'supervisor'`,
      [studentId, supervisorId]
    );

    if (!supervisors.length) {
      req.flash(
        'error',
        'You can only message your assigned supervisor.'
      );

      return res.redirect('/student/messages');
    }

    const supervisor = supervisors[0];

    // Load conversation
    const [messages] = await pool.execute(
      `SELECT
         m.id,
         m.sender_id,
         m.receiver_id,
         m.message,
         m.is_read,
         m.created_at,
         sender.full_name AS sender_name
       FROM messages m
       INNER JOIN users sender ON sender.id = m.sender_id
       WHERE
         (m.sender_id = ? AND m.receiver_id = ?)
         OR
         (m.sender_id = ? AND m.receiver_id = ?)
       ORDER BY m.created_at ASC, m.id ASC`,
      [studentId, supervisorId, supervisorId, studentId]
    );

    // Mark messages received by student as read
    await pool.execute(
      `UPDATE messages
       SET is_read = 1
       WHERE sender_id = ?
         AND receiver_id = ?
         AND is_read = 0`,
      [supervisorId, studentId]
    );

    res.render('student/conversation', {
      title: `Chat with ${supervisor.supervisor_name}`,
      supervisor,
      messages,
      user: req.session.user
    });

  } catch (error) {
    next(error);
  }
});


// ==========================================
// STUDENT: SEND MESSAGE
// URL: POST /student/messages/:supervisorId
// ==========================================
router.post('/messages/:supervisorId', async (req, res, next) => {
  try {
    const studentId = req.session.user.id;
    const supervisorId = Number(req.params.supervisorId);
    const message = String(req.body.message || '').trim();

    if (!Number.isInteger(supervisorId) || supervisorId <= 0) {
      req.flash('error', 'Invalid supervisor.');
      return res.redirect('/student/messages');
    }

    if (!message) {
      req.flash('error', 'Please enter a message.');
      return res.redirect(`/student/messages/${supervisorId}`);
    }

    if (message.length > 5000) {
      req.flash('error', 'Message is too long.');
      return res.redirect(`/student/messages/${supervisorId}`);
    }

    // Confirm supervisor assignment
    const [assignment] = await pool.execute(
      `SELECT u.id
       FROM projects p
       INNER JOIN users u ON u.id = p.supervisor_id
       WHERE p.student_id = ?
         AND u.id = ?
         AND u.role = 'supervisor'
       LIMIT 1`,
      [studentId, supervisorId]
    );

    if (!assignment.length) {
      req.flash(
        'error',
        'You can only message your assigned supervisor.'
      );

      return res.redirect('/student/messages');
    }

    // Save message
    const [result] = await pool.execute(
      `INSERT INTO messages
       (sender_id, receiver_id, message, is_read, created_at)
       VALUES (?, ?, ?, 0, CURRENT_TIMESTAMP)`,
      [studentId, supervisorId, message]
    );

    // Get saved message for live chat
    const [savedMessages] = await pool.execute(
      `SELECT
         m.id,
         m.sender_id,
         m.receiver_id,
         m.message,
         m.is_read,
         m.created_at,
         sender.full_name AS sender_name
       FROM messages m
       INNER JOIN users sender ON sender.id = m.sender_id
       WHERE m.id = ?`,
      [result.insertId]
    );

    // Send message through Socket.IO if available
    const io = req.app.get('io');

    if (io && savedMessages.length) {
      io.to(`user:${supervisorId}`).emit(
        'chat:new-message',
        savedMessages[0]
      );
    }

    return res.redirect(`/student/messages/${supervisorId}`);

  } catch (error) {
    next(error);
  }
});


module.exports = router;
