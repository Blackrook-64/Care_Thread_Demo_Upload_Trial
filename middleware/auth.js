const db = require('../db');

const findUserById = db.prepare(`
  SELECT id, name, username, role
  FROM users
  WHERE id = ?
`);

const findActiveAccess = db.prepare(`
  SELECT a.id
  FROM access a
  JOIN users u ON u.id = a.patient_id AND u.role = 'patient'
  WHERE a.patient_id = ?
    AND a.doctor_id = ?
    AND a.status = 'active'
  LIMIT 1
`);

function attachCurrentUser(req, res, next) {
  res.locals.currentUser = null;
  if (!req.session.userId) {
    return next();
  }

  const user = findUserById.get(req.session.userId);
  if (!user) {
    // Handle stale sessions cleanly (e.g. after running node seed.js).
    return req.session.destroy(() => next());
  }

  req.user = user;
  res.locals.currentUser = user;
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.session.userId) {
      return res.redirect('/login');
    }

    const user = req.user || findUserById.get(req.session.userId);
    if (!user) {
      return req.session.destroy(() => res.redirect('/login'));
    }

    req.user = user;
    res.locals.currentUser = user;

    if (user.role !== role) {
      return res.status(403).render('error', {
        title: 'Access Denied',
        status: 403,
        message: 'You do not have permission to view this page.'
      });
    }

    next();
  };
}

function requireActiveAccess(req, res, next) {
  if (!req.session.userId) {
    return res.redirect('/login');
  }

  const user = req.user || findUserById.get(req.session.userId);
  if (!user) {
    return req.session.destroy(() => res.redirect('/login'));
  }

  if (user.role !== 'doctor') {
    return res.status(403).render('error', {
      title: 'Access Denied',
      status: 403,
      message: 'Only doctors with active access can view this patient.'
    });
  }

  const rawPatientId = req.params.patientId !== undefined ? req.params.patientId : req.body.patient_id;
  const patientId = Number(rawPatientId);
  if (!Number.isInteger(patientId) || patientId <= 0) {
    return res.status(400).render('error', {
      title: 'Invalid Request',
      status: 400,
      message: 'A valid patient ID is required.'
    });
  }

  // Always take the logged-in doctor's ID from the session, never from a form field.
  const row = findActiveAccess.get(patientId, req.session.userId);
  if (!row) {
    return res.status(403).render('error', {
      title: 'Access Denied',
      status: 403,
      message: 'You do not have active access to this patient.'
    });
  }

  req.patientId = patientId;
  next();
}

module.exports = {
  attachCurrentUser,
  requireRole,
  requireActiveAccess
};
