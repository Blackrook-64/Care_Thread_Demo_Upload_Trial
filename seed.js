const db = require('./db');

function daysFromToday(offsetDays) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}

function timestampDaysAgo(offsetDays, hour, minute) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - offsetDays);
  date.setUTCHours(hour, minute, 0, 0);
  return date.toISOString().replace('T', ' ').slice(0, 16);
}

const seed = db.transaction(() => {
  // Clear in dependency order so foreign key constraints stay satisfied.
  db.exec(`
    DELETE FROM messages;
    DELETE FROM followups;
    DELETE FROM symptoms;
    DELETE FROM records;
    DELETE FROM access;
    DELETE FROM doctor_profiles;
    DELETE FROM patient_profiles;
    DELETE FROM users;
    DELETE FROM sqlite_sequence;
  `);

  const insertUser = db.prepare(`
    INSERT INTO users (name, username, role) VALUES (?, ?, ?)
  `);

  const insertPatientProfile = db.prepare(`
    INSERT INTO patient_profiles (user_id, dob, blood_group, conditions, allergies, deficiencies, precautions)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDoctorProfile = db.prepare(`
    INSERT INTO doctor_profiles (user_id, speciality, hospital, call_hours, contact)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertAccess = db.prepare(`
    INSERT INTO access (patient_id, doctor_id, status, granted_at, ended_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertRecord = db.prepare(`
    INSERT INTO records (patient_id, doctor_id, date, type, subject, diagnosis, observation, medicines, caution)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertFollowup = db.prepare(`
    INSERT INTO followups (patient_id, doctor_id, title, due_date, done)
    VALUES (?, ?, ?, ?, ?)
  `);

  const insertMessage = db.prepare(`
    INSERT INTO messages (patient_id, sender_id, body, created_at)
    VALUES (?, ?, ?, ?)
  `);

  // Patients (fictional demo users)
  const ashaId = insertUser.run('Asha Sample', 'asha', 'patient').lastInsertRowid;
  const rohanId = insertUser.run('Rohan Fictional', 'rohan', 'patient').lastInsertRowid;

  insertPatientProfile.run(
    ashaId,
    '1968-04-12',
    'O+',
    'Type 2 Diabetes, Heart Disease (Coronary Artery Disease)',
    'Penicillin (rash and facial swelling)',
    'Vitamin D, Vitamin B12',
    'Avoid NSAIDs due to cardiac risk; confirm fasting status before glucose labs'
  );

  insertPatientProfile.run(
    rohanId,
    '1985-09-23',
    'B+',
    'Mild Hypertension',
    'None known',
    'Iron',
    'Log blood pressure twice a week'
  );

  // Doctors (fictional demo users)
  const drPriyaId = insertUser.run('Dr. Priya Placeholder', 'dr_priya', 'doctor').lastInsertRowid;
  const drKabirId = insertUser.run('Dr. Kabir Example', 'dr_kabir', 'doctor').lastInsertRowid;
  const drMeeraId = insertUser.run('Dr. Meera Mock', 'dr_meera', 'doctor').lastInsertRowid;

  insertDoctorProfile.run(
    drPriyaId,
    'Physician',
    'Demo General Hospital',
    'Mon-Fri 09:00-13:00',
    'ext. 101 (demo)'
  );
  insertDoctorProfile.run(
    drKabirId,
    'Cardiologist',
    'Example Heart Institute',
    'Tue-Sat 14:00-18:00',
    'ext. 204 (demo)'
  );
  insertDoctorProfile.run(
    drMeeraId,
    'Diabetologist',
    'Sample EndoCare Clinic',
    'Mon-Thu 10:00-16:00',
    'ext. 309 (demo)'
  );

  // All 3 doctors active for the main patient (Asha Sample).
  insertAccess.run(ashaId, drPriyaId, 'active', timestampDaysAgo(92, 9, 15), null);
  insertAccess.run(ashaId, drKabirId, 'active', timestampDaysAgo(90, 11, 30), null);
  insertAccess.run(ashaId, drMeeraId, 'active', timestampDaysAgo(88, 10, 0), null);

  // 6 records for Asha Sample spread over ~3 months.
  insertRecord.run(
    ashaId,
    drPriyaId,
    daysFromToday(-88),
    'consultation',
    'Care coordination baseline visit',
    'Type 2 Diabetes with established coronary artery disease',
    'Patient reports occasional fatigue on stairs. No chest pain at rest. BP 138/84 mmHg.',
    'Aspirin 75 mg daily, Atorvastatin 20 mg nightly',
    'Strict penicillin allergy on file — use alternatives for infections.'
  );
  insertRecord.run(
    ashaId,
    drMeeraId,
    daysFromToday(-72),
    'diagnostic',
    'HbA1c and kidney function panel',
    'Suboptimal glycemic control',
    'HbA1c 8.4%, fasting glucose 176 mg/dL, eGFR 78 mL/min. Lipid panel LDL 96 mg/dL.',
    'Continue Metformin 500 mg twice daily pending dose review',
    'Monitor renal function before adding new glucose-lowering agents.'
  );
  insertRecord.run(
    ashaId,
    drKabirId,
    daysFromToday(-56),
    'diagnostic',
    'ECG and resting echocardiogram',
    'Stable coronary artery disease',
    'Normal sinus rhythm. Mild LV diastolic dysfunction; LVEF 52%. No acute ischemic changes.',
    'No change to cardiac regimen',
    'Avoid high-dose NSAIDs; seek urgent care for new exertional chest pain.'
  );
  insertRecord.run(
    ashaId,
    drKabirId,
    daysFromToday(-38),
    'consultation',
    'Cardiology medication review',
    'Controlled blood pressure with stable angina history',
    'BP 126/78 mmHg, HR 68 bpm. Improved walking tolerance after regular morning walks.',
    'Continue Aspirin 75 mg, Atorvastatin 20 mg, Metoprolol succinate 25 mg daily',
    'Watch for dizziness or resting heart rate below 55 bpm.'
  );
  insertRecord.run(
    ashaId,
    drMeeraId,
    daysFromToday(-21),
    'consultation',
    'Diabetes therapy adjustment',
    'Type 2 Diabetes requiring additional agent',
    'Home fasting readings range 145-168 mg/dL. Mild Vitamin B12 borderline low.',
    'Metformin 1000 mg twice daily, Empagliflozin 10 mg daily, Vitamin B12 1000 mcg daily',
    'Stay hydrated and report urinary symptoms or unexplained fatigue.'
  );
  insertRecord.run(
    ashaId,
    drPriyaId,
    daysFromToday(-9),
    'consultation',
    'Mild sinusitis treatment',
    'Acute bacterial sinusitis',
    'Five days of facial pressure and low-grade fever. Lungs clear, BP 124/76 mmHg.',
    'Azithromycin 500 mg day 1 then 250 mg days 2-5',
    'Prescribed macrolide instead of amoxicillin due to documented penicillin allergy.'
  );

  // 2 follow-ups for Asha Sample (one overdue, one upcoming).
  insertFollowup.run(
    ashaId,
    drMeeraId,
    'Repeat HbA1c and fasting blood glucose test',
    daysFromToday(-7),
    0
  );
  insertFollowup.run(
    ashaId,
    drKabirId,
    'Follow-up ECG and blood pressure review',
    daysFromToday(14),
    0
  );

  // 4 doctor-to-doctor chat messages for Asha Sample.
  insertMessage.run(
    ashaId,
    drPriyaId,
    'Shared baseline record for Asha Sample. Please note the documented penicillin allergy (rash and swelling) before prescribing any antibiotics.',
    timestampDaysAgo(24, 9, 40)
  );
  insertMessage.run(
    ashaId,
    drMeeraId,
    'Fasting sugars stayed around 145-168 mg/dL. From a diabetes standpoint I would like to add empagliflozin 10 mg daily — any cardiac concerns, Dr. Kabir?',
    timestampDaysAgo(22, 11, 15)
  );
  insertMessage.run(
    ashaId,
    drKabirId,
    'No objections from cardiology; empagliflozin is a good fit given her CAD and eGFR of 78. I will watch blood pressure and hydration at the next check.',
    timestampDaysAgo(21, 15, 5)
  );
  insertMessage.run(
    ashaId,
    drPriyaId,
    'Saw Asha for sinusitis today. Avoided beta-lactams due to penicillin allergy and started a 5-day azithromycin course. Blood pressure looks steady.',
    timestampDaysAgo(9, 10, 20)
  );
});

seed();

console.log('Seed complete:');
console.log('  Patients: 2 (Asha Sample [main], Rohan Fictional)');
console.log('  Doctors:  3 (Physician, Cardiologist, Diabetologist)');
console.log('  Access:   3 active doctors for Asha Sample');
console.log('  Records:  6 records over ~3 months');
console.log('  Follow-ups: 2 (1 overdue, 1 upcoming)');
console.log('  Messages: 4 chat messages');
