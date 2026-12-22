const express = require('express');
const db = require('../db');
const { requireRole, requireActiveAccess } = require('../middleware/auth');

const router = express.Router({ mergeParams: true });

function nowTimestamp() {
  return new Date().toISOString().replace('T', ' ').slice(0, 16);
}

const getPatientSummary = db.prepare(`
  SELECT
    u.id,
    u.name,
    u.username,
    pp.allergies,
    pp.precautions
  FROM users u
  LEFT JOIN patient_profiles pp ON pp.user_id = u.id
  WHERE u.id = ? AND u.role = 'patient'
`);

const listActiveTeam = db.prepare(`
  SELECT
    u.id,
    u.name,
    dp.speciality
  FROM access a
  JOIN users u ON u.id = a.doctor_id AND u.role = 'doctor'
  LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
  WHERE a.patient_id = ?
    AND a.status = 'active'
  GROUP BY u.id
  ORDER BY u.name ASC
`);

const listMessages = db.prepare(`
  SELECT
    m.id,
    m.sender_id,
    m.body,
    m.created_at,
    u.name AS sender_name,
    dp.speciality AS sender_speciality
  FROM messages m
  JOIN users u ON u.id = m.sender_id
  LEFT JOIN doctor_profiles dp ON dp.user_id = m.sender_id
  WHERE m.patient_id = ?
  ORDER BY m.id ASC
`);

const listMessagesAfterId = db.prepare(`
  SELECT
    m.id,
    m.sender_id,
    m.body,
    m.created_at,
    u.name AS sender_name,
    dp.speciality AS sender_speciality
  FROM messages m
  JOIN users u ON u.id = m.sender_id
  LEFT JOIN doctor_profiles dp ON dp.user_id = m.sender_id
  WHERE m.patient_id = ?
    AND m.id > ?
  ORDER BY m.id ASC
`);

const insertMessage = db.prepare(`
  INSERT INTO messages (patient_id, sender_id, body, created_at)
  VALUES (?, ?, ?, ?)
`);

// Strictly doctors-only and strictly active access for every chat endpoint.
router.use(requireRole('doctor'));
router.use(requireActiveAccess);

router.get('/', (req, res) => {
  const patient = getPatientSummary.get(req.patientId);
  if (!patient) {
    return res.status(404).render('error', {
      title: 'Not Found',
      status: 404,
      message: 'Patient not found.'
    });
  }

  const messages = listMessages.all(req.patientId);
  const lastId = messages.length > 0 ? messages[messages.length - 1].id : 0;
  const activeTeam = listActiveTeam.all(req.patientId);

  res.render('doctor/chat', {
    title: `Discussion — ${patient.name}`,
    patient,
    messages,
    lastId,
    activeTeam,
    error: req.query.error === 'empty'
      ? 'Please enter a message before sending.'
      : req.query.error === 'too_long'
        ? 'Message is too long (maximum 2,000 characters).'
        : null
  });
});

// Polling endpoint returning only newer messages as JSON.
router.get('/messages', (req, res) => {
  const rawAfterId = Number(req.query.afterId);
  const afterId = Number.isInteger(rawAfterId) && rawAfterId >= 0 ? rawAfterId : 0;

  const messages = listMessagesAfterId.all(req.patientId, afterId);
  const latestId = messages.length > 0 ? messages[messages.length - 1].id : afterId;

  res.json({
    messages,
    latestId
  });
});

router.post('/', (req, res) => {
  // Always take sender ID from the session, never from a form field.
  const senderId = req.session.userId;
  const body = (req.body.body || '').trim();

  if (!body) {
    return res.redirect(`/doctor/patients/${req.patientId}/chat?error=empty`);
  }

  if (body.length > 2000) {
    return res.redirect(`/doctor/patients/${req.patientId}/chat?error=too_long`);
  }

  insertMessage.run(req.patientId, senderId, body, nowTimestamp());
  return res.redirect(`/doctor/patients/${req.patientId}/chat`);
});

module.exports = router;
