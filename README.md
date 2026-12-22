# CareRecord Demo

A minimal hackathon demo showing one shared patient record, patient-controlled doctor access, and a doctor-to-doctor discussion thread per patient.

> **Demo only:** All users and clinical data are fictional. Passwordless login is used strictly for the demo. Not for clinical use.

## Stack

- Node.js, Express, EJS (server-rendered)
- SQLite via `better-sqlite3`
- `express-session`
- Plain CSS (`public/style.css`) — no React, no TypeScript, no CSS framework, no build step
- Minimal client-side JS only for 5-second chat polling

## Run locally

```bash
npm install
# If npm 12 blocks native install scripts:
npm install-scripts approve better-sqlite3 && npm rebuild better-sqlite3

node seed.js   # resets and fills demo data
node app.js    # starts http://localhost:3000
```

Running `node seed.js` at any time wipes all tables and restores the clean fictional dataset.

## Seeded demo users

Pick any user from `/login` (no passwords):

- **Patients:** `Asha Sample` (`asha`, main patient: Type 2 Diabetes, Coronary Artery Disease, Penicillin allergy, 3 active doctors, 6 records, 2 follow-ups with 1 overdue, 4 chat messages) and `Rohan Fictional` (`rohan`, empty history)
- **Doctors:** `Dr. Priya Placeholder` (Physician), `Dr. Kabir Example` (Cardiologist), `Dr. Meera Mock` (Diabetologist)

## Demo script (end-to-end)

1. Sign in as **Asha Sample** → open **Symptoms** (`/patient/symptoms`) and log a symptom.
2. Sign in as **Dr. Kabir Example** (Cardiologist) → open **Asha Sample** (`/doctor/patients/1`). Confirm the sticky **ALLERGIES / PRECAUTIONS** banner, other doctors' ongoing treatments, and the new symptom.
3. Click **+ Add record** → save a record with a **caution** and an optional **follow-up**.
4. In a second/private window, sign in as **Dr. Meera Mock** (Diabetologist) → see Dr. Kabir's new record and caution under **Other Doctors' Ongoing Treatments** → open **Discussion chat** (`/doctor/patients/1/chat`) and post a note about it.
5. Watch Dr. Kabir's chat window pick up the new message within 5 seconds without clearing any text being typed.
6. Back as **Asha Sample** → open **My Doctors** (`/patient/doctors`), remove **Dr. Kabir Example** (confirm step sets `status = 'past'`, records remain under **Past Treatments**).
7. Try opening `/doctor/patients/1` or `/doctor/patients/1/chat` as Dr. Kabir → blocked with `403 Access Denied`. Re-add anytime from **Past Doctors**.

## Key rules enforced

- Server-side `requireRole` and `requireActiveAccess` (`access.status = 'active'`) on every patient page, doctor patient view, record form, and chat endpoint (including polling).
- Removing a doctor sets `status = 'past'` and `ended_at`; records are never deleted.
- Records are append-only (no edit/delete).
- Logged-in user ID is always read from `req.session.userId`, never from form fields.
- Parameterized SQL queries and escaped EJS output (`<%= %>`).

## Structure

```
app.js            server setup and route mounting
db.js             SQLite connection and schema
seed.js           resets and fills fictional demo data
middleware/       auth.js (attachCurrentUser, requireRole, requireActiveAccess)
routes/           auth.js, patient.js, doctor.js, chat.js
views/            login.ejs, error.ejs, patient/, doctor/, partials/
public/style.css  plain responsive stylesheet
```
