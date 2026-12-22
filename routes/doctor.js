const express = require('express');
const db = require('../db');
const { requireRole, requireActiveAccess } = require('../middleware/auth');

const router = express.Router();

const ALLOWED_RECORD_TYPES = ['consultation', 'chemo', 'radiation', 'diagnostic'];

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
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

const listActivePatientsForDoctor = db.prepare(`
  SELECT
    u.id,
    u.name,
    u.username,
    pp.dob,
    pp.conditions,
    pp.allergies,
    a.granted_at,
    (
      SELECT COUNT(*)
      FROM records r
      WHERE r.patient_id = u.id
    ) AS record_count,
    (
      SELECT COUNT(*)
      FROM followups f
      WHERE f.patient_id = u.id
        AND f.done = 0
        AND f.due_date < ?
    ) AS overdue_count
  FROM access a
  JOIN users u ON u.id = a.patient_id AND u.role = 'patient'
  LEFT JOIN patient_profiles pp ON pp.user_id = u.id
  WHERE a.doctor_id = ?
    AND a.status = 'active'
  GROUP BY u.id
  ORDER BY u.name ASC
`);

const getPatientProfile = db.prepare(`
  SELECT
    u.id,
    u.name,
    u.username,
    pp.dob,
    pp.blood_group,
    pp.conditions,
    pp.allergies,
    pp.deficiencies,
    pp.precautions
  FROM users u
  LEFT JOIN patient_profiles pp ON pp.user_id = u.id
  WHERE u.id = ? AND u.role = 'patient'
`);

const listRecordsForPatient = db.prepare(`
  SELECT
    r.id,
    r.doctor_id,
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

const listRecentSymptoms = db.prepare(`
  SELECT id, date, description, severity
  FROM symptoms
  WHERE patient_id = ?
  ORDER BY date DESC, id DESC
  LIMIT 20
`);

const insertRecord = db.prepare(`
  INSERT INTO records (patient_id, doctor_id, date, type, subject, diagnosis, observation, medicines, caution)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
`);

const insertFollowup = db.prepare(`
  INSERT INTO followups (patient_id, doctor_id, title, due_date, done)
  VALUES (?, ?, ?, ?, 0)
`);

const createRecordWithOptionalFollowup = db.transaction((data) => {
  insertRecord.run(
    data.patientId,
    data.doctorId,
    data.date,
    data.type,
    data.subject,
    data.diagnosis || null,
    data.observation || null,
    data.medicines || null,
    data.caution || null
  );

  if (data.followupTitle && data.followupDueDate) {
    insertFollowup.run(
      data.patientId,
      data.doctorId,
      data.followupTitle,
      data.followupDueDate
    );
  }
});

router.use(requireRole('doctor'));

// 1. Doctor dashboard: list of patients with active access for the session doctor.
router.get('/', (req, res) => {
  const doctorId = req.session.userId;
  const patients = listActivePatientsForDoctor.all(todayIsoDate(), doctorId).map((p) => ({
    ...p,
    age: calculateAge(p.dob)
  }));

  res.render('doctor/dashboard', {
    title: 'Doctor Dashboard',
    patients
  });
});

// 2. Patient view (guarded by requireActiveAccess).
router.get('/patients/:patientId', requireActiveAccess, (req, res) => {
  const doctorId = req.session.userId;
  const patient = getPatientProfile.get(req.patientId);
  if (!patient) {
    return res.status(404).render('error', {
      title: 'Not Found',
      status: 404,
      message: 'Patient not found.'
    });
  }

  const allRecords = listRecordsForPatient.all(req.patientId);
  const myRecords = allRecords.filter((r) => r.doctor_id === doctorId);
  const otherOngoingRecords = allRecords.filter(
    (r) => r.doctor_id !== doctorId && r.is_active === 1
  );
  const pastRecords = allRecords.filter(
    (r) => r.doctor_id !== doctorId && r.is_active !== 1
  );
  const recentSymptoms = listRecentSymptoms.all(req.patientId);

  res.render('doctor/patient_overview', {
    title: patient.name,
    patient,
    age: calculateAge(patient.dob),
    myRecords,
    otherOngoingRecords,
    pastRecords,
    recentSymptoms,
    saved: req.query.saved === '1',
    savedFollowup: req.query.followup === '1'
  });
});

// 3a. Add record form (guarded by requireActiveAccess).
router.get('/patients/:patientId/records/new', requireActiveAccess, (req, res) => {
  const patient = getPatientProfile.get(req.patientId);
  if (!patient) {
    return res.status(404).render('error', {
      title: 'Not Found',
      status: 404,
      message: 'Patient not found.'
    });
  }

  res.render('doctor/record_new', {
    title: `Add Record — ${patient.name}`,
    patient,
    recordTypes: ALLOWED_RECORD_TYPES,
    form: {
      date: todayIsoDate(),
      type: 'consultation',
      subject: '',
      diagnosis: '',
      observation: '',
      medicines: '',
      caution: '',
      followup_title: '',
      followup_due_date: ''
    },
    error: null
  });
});

// 3b. Save new record + optional follow-up (guarded by requireActiveAccess).
router.post('/patients/:patientId/records', requireActiveAccess, (req, res) => {
  const doctorId = req.session.userId;
  const patientId = req.patientId;
  const patient = getPatientProfile.get(patientId);
  if (!patient) {
    return res.status(404).render('error', {
      title: 'Not Found',
      status: 404,
      message: 'Patient not found.'
    });
  }

  const form = {
    date: (req.body.date || '').trim(),
    type: (req.body.type || '').trim(),
    subject: (req.body.subject || '').trim(),
    diagnosis: (req.body.diagnosis || '').trim(),
    observation: (req.body.observation || '').trim(),
    medicines: (req.body.medicines || '').trim(),
    caution: (req.body.caution || '').trim(),
    followup_title: (req.body.followup_title || '').trim(),
    followup_due_date: (req.body.followup_due_date || '').trim()
  };

  let error = null;
  if (!isValidIsoDate(form.date)) {
    error = 'Please enter a valid record date (YYYY-MM-DD).';
  } else if (!ALLOWED_RECORD_TYPES.includes(form.type)) {
    error = 'Please select a valid record type.';
  } else if (!form.subject) {
    error = 'Please enter a subject for this record.';
  } else if (
    (form.followup_title && !form.followup_due_date) ||
    (!form.followup_title && form.followup_due_date)
  ) {
    error = 'To add a follow-up reminder, provide both a follow-up title and due date.';
  } else if (form.followup_due_date && !isValidIsoDate(form.followup_due_date)) {
    error = 'Please enter a valid follow-up due date (YYYY-MM-DD).';
  }

  if (error) {
    return res.status(400).render('doctor/record_new', {
      title: `Add Record — ${patient.name}`,
      patient,
      recordTypes: ALLOWED_RECORD_TYPES,
      form,
      error
    });
  }

  createRecordWithOptionalFollowup({
    patientId,
    doctorId,
    date: form.date,
    type: form.type,
    subject: form.subject,
    diagnosis: form.diagnosis,
    observation: form.observation,
    medicines: form.medicines,
    caution: form.caution,
    followupTitle: form.followup_title,
    followupDueDate: form.followup_due_date
  });

  const suffix = form.followup_title && form.followup_due_date ? '&followup=1' : '';
  return res.redirect(`/doctor/patients/${patientId}?saved=1${suffix}`);
});

module.exports = router;
