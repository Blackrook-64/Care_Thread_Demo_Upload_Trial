const express = require('express');
const db = require('../db');

const router = express.Router();

const listUsersForLogin = db.prepare(`
  SELECT
    u.id,
    u.name,
    u.username,
    u.role,
    dp.speciality,
    dp.hospital,
    pp.conditions
  FROM users u
  LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
  LEFT JOIN patient_profiles pp ON pp.user_id = u.id
  ORDER BY CASE u.role WHEN 'patient' THEN 0 ELSE 1 END, u.id ASC
`);

const findUserById = db.prepare(`
  SELECT id, name, username, role
  FROM users
  WHERE id = ?
`);

function homePathForRole(role) {
  return role === 'patient' ? '/patient' : '/doctor';
}

router.get('/', (req, res) => {
  if (req.user) {
    return res.redirect(homePathForRole(req.user.role));
  }
  return res.redirect('/login');
});

router.get('/login', (req, res) => {
  const users = listUsersForLogin.all();
  res.render('login', {
    title: 'Demo Login',
    patients: users.filter((u) => u.role === 'patient'),
    doctors: users.filter((u) => u.role === 'doctor'),
    error: null
  });
});

router.post('/login', (req, res) => {
  const userId = Number(req.body.user_id);
  const user = Number.isInteger(userId) && userId > 0 ? findUserById.get(userId) : null;

  if (!user) {
    const users = listUsersForLogin.all();
    return res.status(400).render('login', {
      title: 'Demo Login',
      patients: users.filter((u) => u.role === 'patient'),
      doctors: users.filter((u) => u.role === 'doctor'),
      error: 'Please select a valid demo user.'
    });
  }

  req.session.regenerate((err) => {
    if (err) {
      return res.status(500).render('error', {
        title: 'Server Error',
        status: 500,
        message: 'Could not start your session. Please try again.'
      });
    }

    req.session.userId = user.id;
    return res.redirect(homePathForRole(user.role));
  });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.redirect('/login');
  });
});

module.exports = router;
