
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const session = require('express-session');
const MySQLStore = require('express-mysql-session')(session);
const flash = require('connect-flash');
const helmet = require('helmet');
const methodOverride = require('method-override');

const required = ['DB_HOST', 'DB_USER', 'DB_NAME'];
const missing = required.filter(k => !process.env[k]);

if (missing.length) {
  console.error('Missing .env values:', missing.join(', '));
  process.exit(1);
}

const app = express();
const server = http.createServer(app);

const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride('_method'));
app.use(express.static(path.join(__dirname, 'public')));

// MySQL session store
const sessionStore = new MySQLStore({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME,
  createDatabaseTable: true
});

sessionStore.on('error', err => {
  console.error('SESSION STORE:', err.message);
});

// Shared session middleware
const sessionMiddleware = session({
  name: 'rp_fyp.sid',
  secret: process.env.SESSION_SECRET || 'development-only-secret',
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 2 * 60 * 60 * 1000
  }
});

app.use(sessionMiddleware);

// Share Express session with Socket.IO
io.engine.use(sessionMiddleware);

// Socket.IO authentication
io.use((socket, next) => {
  const user = socket.request.session?.user;

  if (!user || !user.id) {
    return next(new Error('Authentication required'));
  }

  socket.data.userId = user.id;
  socket.data.role = user.role;
  socket.data.fullName = user.full_name;

  next();
});

// Socket.IO connections
io.on('connection', socket => {
  const userId = socket.data.userId;

  // Each user joins their private room
  socket.join(`user:${userId}`);

  console.log(
    `CHAT CONNECTED: ${socket.data.fullName || 'User'} (${userId})`
  );

  socket.on('disconnect', () => {
    console.log(`CHAT DISCONNECTED: User ${userId}`);
  });
});

// Make Socket.IO available inside Express routes
app.set('io', io);

app.use(flash());

app.use((req, res, next) => {
  res.locals.currentUser = req.session.user || null;
  res.locals.success = req.flash('success');
  res.locals.error = req.flash('error');
  res.locals.warning = req.flash('warning');
  next();
});

app.get('/', (req, res) => {
  if (req.session.user) return res.redirect('/dashboard');
  res.render('home', { title: 'RP Musanze FYP Portal' });
});

// Existing routes - preserved
app.use('/', require('./routes/auth'));
app.use('/dashboard', require('./routes/dashboard'));
app.use('/student', require('./routes/student'));
app.use('/supervisor', require('./routes/supervisor'));
app.use('/admin', require('./routes/admin'));

// 404 handler
app.use((req, res) => {
  res.status(404).render('errors/404', {
    title: 'Page not found'
  });
});

// Error handler
app.use((err, req, res, next) => {
  console.error('APPLICATION ERROR:', err);

  if (res.headersSent) return next(err);

  res.status(500).render('errors/500', {
    title: 'Server error'
  });
});

// Start HTTP + Socket.IO server
server.listen(PORT, () => {
  console.log(`RP Musanze FYP Portal running at http://localhost:${PORT}`);
  console.log('Socket.IO chat server is ready.');
});