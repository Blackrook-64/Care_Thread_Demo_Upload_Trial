const express = require('express');
const db = require('../db');
const { requireRole } = require('../middleware/auth');

const router = express.Router();

const ALLOWED_SEVERITIES = ['Mild', 'Moderate', 'Severe'];

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function nowTimestamp() {
  return new Date().toISOString().replace('T', ' ').slice(0, 16);
}

function isValidIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

function calculateAge(dob) {
  if (!isValidIsoDate(dob)) {
    return null;
  }
  const [year, month, day] = dob.split('-').map(Number);
  const today = new Date();
  let age = today.getUTCFullYear() - year;
  const monthDiff = today.getUTCMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && today.getUTCDate() < day)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

const getProfile = db.prepare(`
  SELECT user_id, dob, blood_group, conditions, allergies, deficiencies, precautions
  FROM patient_profiles
  WHERE user_id = ?
`);

const upsertProfile = db.prepare(`
  INSERT INTO patient_profiles (user_id, dob, blood_group, conditions, allergies, deficiencies, precautions)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(user_id) DO UPDATE SET
    dob = excluded.dob,
    blood_group = excluded.blood_group,
    conditions = excluded.conditions,
    allergies = excluded.allergies,
    deficiencies = excluded.deficiencies,
    precautions = excluded.precautions
`);

const listRecordsWithStatus = db.prepare(`
  SELECT
    r.id,
    r.date,
    r.type,
    r.subject,
    r.diagnosis,
    r.observation,
    r.medicines,
    r.caution,
    u.name AS doctor_name,
    dp.speciality AS doctor_speciality,
    EXISTS (
      SELECT 1
      FROM access a
      WHERE a.patient_id = r.patient_id
        AND a.doctor_id = r.doctor_id
        AND a.status = 'active'
    ) AS is_active
  FROM records r
  JOIN users u ON u.id = r.doctor_id
  LEFT JOIN doctor_profiles dp ON dp.user_id = r.doctor_id
  WHERE r.patient_id = ?
  ORDER BY r.date DESC, r.id DESC
`);

const listSymptoms = db.prepare(`
  SELECT id, date, description, severity
  FROM symptoms
  WHERE patient_id = ?
  ORDER BY date DESC, id DESC
`);

const insertSymptom = db.prepare(`
  INSERT INTO symptoms (patient_id, date, description, severity)
  VALUES (?, ?, ?, ?)
`);

const listFollowups = db.prepare(`
  SELECT
    f.id,
    f.title,
    f.due_date,
    f.done,
    u.name AS doctor_name,
    dp.speciality AS doctor_speciality
  FROM followups f
  JOIN users u ON u.id = f.doctor_id
  LEFT JOIN doctor_profiles dp ON dp.user_id = f.doctor_id
  WHERE f.patient_id = ?
  ORDER BY f.done ASC, f.due_date ASC, f.id ASC
`);

const countActiveDoctors = db.prepare(`
  SELECT COUNT(DISTINCT doctor_id) AS count
  FROM access
  WHERE patient_id = ? AND status = 'active'
`);

const listActiveDoctors = db.prepare(`
  SELECT
    u.id,
    u.name,
    u.username,
    dp.speciality,
    dp.hospital,
    dp.call_hours,
    dp.contact,
    a.granted_at
  FROM access a
  JOIN users u ON u.id = a.doctor_id AND u.role = 'doctor'
  LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
  WHERE a.patient_id = ?
    AND a.status = 'active'
  GROUP BY u.id
  ORDER BY u.name ASC
`);

const listPastDoctors = db.prepare(`
  SELECT
    u.id,
    u.name,
    u.username,
    dp.speciality,
    dp.hospital,
    dp.call_hours,
    dp.contact,
    a.granted_at,
    a.ended_at
  FROM access a
  JOIN users u ON u.id = a.doctor_id AND u.role = 'doctor'
  LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
  WHERE a.patient_id = ?
    AND a.status = 'past'
    AND a.id = (
      SELECT MAX(a2.id)
      FROM access a2
      WHERE a2.patient_id = a.patient_id
        AND a2.doctor_id = a.doctor_id
        AND a2.status = 'past'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM access a3
      WHERE a3.patient_id = a.patient_id
        AND a3.doctor_id = a.doctor_id
        AND a3.status = 'active'
    )
  ORDER BY a.ended_at DESC, u.name ASC
`);

const listAvailableDoctors = db.prepare(`
  SELECT
    u.id,
    u.name,
    u.username,
    dp.speciality,
    dp.hospital,
    dp.call_hours,
    dp.contact,
    EXISTS (
      SELECT 1
      FROM access ap
      WHERE ap.patient_id = ?
        AND ap.doctor_id = u.id
        AND ap.status = 'past'
    ) AS was_past
  FROM users u
  LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
  WHERE u.role = 'doctor'
    AND NOT EXISTS (
      SELECT 1
      FROM access aa
      WHERE aa.patient_id = ?
        AND aa.doctor_id = u.id
        AND aa.status = 'active'
    )
  ORDER BY u.name ASC
`);

const findDoctorById = db.prepare(`
  SELECT
    u.id,
    u.name,
    u.username,
    dp.speciality,
    dp.hospital,
    dp.call_hours,
    dp.contact
  FROM users u
  LEFT JOIN doctor_profiles dp ON dp.user_id = u.id
  WHERE u.id = ? AND u.role = 'doctor'
`);

const findActiveAccessRow = db.prepare(`
  SELECT id, granted_at
  FROM access
  WHERE patient_id = ? AND doctor_id = ? AND status = 'active'
  LIMIT 1
`);

const insertAccess = db.prepare(`
  INSERT INTO access (patient_id, doctor_id, status, granted_at, ended_at)
  VALUES (?, ?, 'active', ?, NULL)
`);

const deactivateAccess = db.prepare(`
  UPDATE access
  SET status = 'past', ended_at = ?
  WHERE patient_id = ? AND doctor_id = ? AND status = 'active'
`);

const countRecordsByDoctor = db.prepare(`
  SELECT COUNT(*) AS count
  FROM records
  WHERE patient_id = ? AND doctor_id = ?
`);

router.use(requireRole('patient'));

router.get('/', (req, res) => {
  const patientId = req.session.userId;
  const today = todayIsoDate();
  const profile = getProfile.get(patientId) || {};
  const records = listRecordsWithStatus.all(patientId);
  const symptoms = listSymptoms.all(patientId);
  const followups = listFollowups.all(patientId);
  const activeDoctorCount = countActiveDoctors.get(patientId).count;

  const ongoingCount = records.filter((r) => r.is_active === 1).length;
  const pastCount = records.length - ongoingCount;
  const overdueFollowups = followups.filter((f) => f.done === 0 && f.due_date < today);

  res.render('patient/dashboard', {
    title: 'Patient Dashboard',
    activeNav: 'dashboard',
    profile,
    age: calculateAge(profile.dob),
    activeDoctorCount,
    ongoingCount,
    pastCount,
    symptomCount: symptoms.length,
    followupCount: followups.filter((f) => f.done === 0).length,
    overdueCount: overdueFollowups.length,
    overdueFollowups
  });
});

router.get('/profile', (req, res) => {
  const patientId = req.session.userId;
  const profile = getProfile.get(patientId) || {};

  res.render('patient/profile', {
    title: 'Medical Profile',
    activeNav: 'profile',
    profile,
    age: calculateAge(profile.dob),
    saved: req.query.saved === '1',
    error: null
  });
});

router.post('/profile', (req, res) => {
  const patientId = req.session.userId;
  const dob = (req.body.dob || '').trim();
  const bloodGroup = (req.body.blood_group || '').trim();
  const conditions = (req.body.conditions || '').trim();
  const allergies = (req.body.allergies || '').trim();
  const deficiencies = (req.body.deficiencies || '').trim();
  const precautions = (req.body.precautions || '').trim();

  if (dob && !isValidIsoDate(dob)) {
    return res.status(400).render('patient/profile', {
      title: 'Medical Profile',
      activeNav: 'profile',
      profile: {
        dob,
        blood_group: bloodGroup,
        conditions,
        allergies,
        deficiencies,
        precautions
      },
      age: null,
      saved: false,
      error: 'Please enter a valid date of birth (YYYY-MM-DD).'
    });
  }

  upsertProfile.run(
    patientId,
    dob || null,
    bloodGroup || null,
    conditions || null,
    allergies || null,
    deficiencies || null,
    precautions || null
  );

  return res.redirect('/patient/profile?saved=1');
});

router.get('/records', (req, res) => {
  const patientId = req.session.userId;
  const allRecords = listRecordsWithStatus.all(patientId);
  const ongoingRecords = allRecords.filter((r) => r.is_active === 1);
  const pastRecords = allRecords.filter((r) => r.is_active !== 1);

  res.render('patient/records', {
    title: 'Treatment Timeline',
    activeNav: 'records',
    ongoingRecords,
    pastRecords
  });
});

router.get('/symptoms', (req, res) => {
  const patientId = req.session.userId;
  const symptoms = listSymptoms.all(patientId);

  res.render('patient/symptoms', {
    title: 'Symptoms',
    activeNav: 'symptoms',
    symptoms,
    severities: ALLOWED_SEVERITIES,
    form: {
      date: todayIsoDate(),
      description: '',
      severity: 'Mild'
    },
    saved: req.query.saved === '1',
    error: null
  });
});

router.post('/symptoms', (req, res) => {
  const patientId = req.session.userId;
  const dateInput = (req.body.date || '').trim() || todayIsoDate();
  const description = (req.body.description || '').trim();
  const severity = (req.body.severity || '').trim();

  let error = null;
  if (!description) {
    error = 'Please describe your symptom.';
  } else if (!isValidIsoDate(dateInput)) {
    error = 'Please enter a valid date (YYYY-MM-DD).';
  } else if (!ALLOWED_SEVERITIES.includes(severity)) {
    error = 'Please choose a valid severity level.';
  }

  if (error) {
    const symptoms = listSymptoms.all(patientId);
    return res.status(400).render('patient/symptoms', {
      title: 'Symptoms',
      activeNav: 'symptoms',
      symptoms,
      severities: ALLOWED_SEVERITIES,
      form: {
        date: dateInput,
        description,
        severity: ALLOWED_SEVERITIES.includes(severity) ? severity : 'Mild'
      },
      saved: false,
      error
    });
  }

  insertSymptom.run(patientId, dateInput, description, severity);
  return res.redirect('/patient/symptoms?saved=1');
});

router.get('/followups', (req, res) => {
  const patientId = req.session.userId;
  const today = todayIsoDate();
  const followups = listFollowups.all(patientId).map((item) => ({
    ...item,
    is_overdue: item.done === 0 && item.due_date < today
  }));

  res.render('patient/followups', {
    title: 'Follow-up Reminders',
    activeNav: 'followups',
    followups,
    today
  });
});

router.get('/doctors', (req, res) => {
  const patientId = req.session.userId;
  const noticeMap = {
    added: 'Doctor added. They now have active access to your shared record and chat.',
    removed: 'Doctor access ended. They can no longer open your record or chat; past records are kept.',
    already_active: 'That doctor already has active access.',
    not_active: 'That doctor does not currently have active access.'
  };
  const noticeKey = req.query.notice || '';

  res.render('patient/doctors', {
    title: 'My Doctors',
    activeNav: 'doctors',
    activeDoctors: listActiveDoctors.all(patientId),
    pastDoctors: listPastDoctors.all(patientId),
    availableDoctors: listAvailableDoctors.all(patientId, patientId),
    notice: noticeMap[noticeKey] || null,
    noticeType: noticeKey === 'not_active' ? 'warning' : 'success',
    error: req.query.error === 'invalid_doctor' ? 'Please select a valid doctor from the list.' : null
  });
});

router.post('/doctors/add', (req, res) => {
  const patientId = req.session.userId;
  const doctorId = Number(req.body.doctor_id);

  if (!Number.isInteger(doctorId) || doctorId <= 0) {
    return res.redirect('/patient/doctors?error=invalid_doctor');
  }

  const doctor = findDoctorById.get(doctorId);
  if (!doctor) {
    return res.redirect('/patient/doctors?error=invalid_doctor');
  }

  if (findActiveAccessRow.get(patientId, doctorId)) {
    return res.redirect('/patient/doctors?notice=already_active');
  }

  insertAccess.run(patientId, doctorId, nowTimestamp());
  return res.redirect('/patient/doctors?notice=added');
});

router.get('/doctors/:doctorId/remove', (req, res) => {
  const patientId = req.session.userId;
  const doctorId = Number(req.params.doctorId);

  if (!Number.isInteger(doctorId) || doctorId <= 0) {
    return res.redirect('/patient/doctors?error=invalid_doctor');
  }

  const doctor = findDoctorById.get(doctorId);
  const accessRow = findActiveAccessRow.get(patientId, doctorId);
  if (!doctor || !accessRow) {
    return res.redirect('/patient/doctors?notice=not_active');
  }

  const recordCount = countRecordsByDoctor.get(patientId, doctorId).count;

  res.render('patient/doctor_remove_confirm', {
    title: 'Confirm Remove Doctor',
    activeNav: 'doctors',
    doctor,
    grantedAt: accessRow.granted_at,
    recordCount
  });
});

router.post('/doctors/:doctorId/remove', (req, res) => {
  const patientId = req.session.userId;
  const doctorId = Number(req.params.doctorId);

  if (!Number.isInteger(doctorId) || doctorId <= 0) {
    return res.redirect('/patient/doctors?error=invalid_doctor');
  }

  const result = deactivateAccess.run(nowTimestamp(), patientId, doctorId);
  if (result.changes === 0) {
    return res.redirect('/patient/doctors?notice=not_active');
  }

  return res.redirect('/patient/doctors?notice=removed');
});

module.exports = router;
