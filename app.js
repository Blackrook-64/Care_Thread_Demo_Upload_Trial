const path = require('path');
const express = require('express');
const session = require('express-session');

// Initialize SQLite connection and schema on startup.
require('./db');

const { attachCurrentUser } = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const patientRoutes = require('./routes/patient');
const doctorRoutes = require('./routes/doctor');
const chatRoutes = require('./routes/chat');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(
  session({
    secret: process.env.SESSION_SECRET || 'care-record-hackathon-demo-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax'
    }
  })
);

app.use(attachCurrentUser);

app.use('/', authRoutes);
app.use('/patient', patientRoutes);
app.use('/doctor/patients/:patientId/chat', chatRoutes);
app.use('/doctor', doctorRoutes);

app.use((req, res) => {
  res.status(404).render('error', {
    title: 'Not Found',
    status: 404,
    message: 'The page you requested does not exist.'
  });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).render('error', {
    title: 'Server Error',
    status: 500,
    message: 'Something went wrong on the server.'
  });
});

app.listen(PORT, () => {
  console.log(`CareRecord Demo running at http://localhost:${PORT}`);
});
