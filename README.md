# UNIVERSITY CHAOS — Smart University Registration & Fee Portal

**CITE 2026 · Web Development Competition · COMSATS University Islamabad, Abbottabad Campus**

A lightweight, full-stack campus portal built with HTML5, CSS3, vanilla JavaScript, Node.js, Express 5 and SQLite. It uses the organizer-provided synthetic dataset and focuses on the two highest-value problem areas in the brief: fraud-resistant fee records and fair course-seat allocation under concurrent requests.

## 1. Requirements

- Node.js **22.5 or later** (the project uses the built-in `node:sqlite` module).
- npm.
- No frontend build step, paid API, cloud account or real payment gateway.

The frontend has no React, bundler or third-party runtime dependency. Express is the only npm dependency. An offline Express-compatible fallback is included so the same project can be smoke-tested in an environment where npm packages cannot be downloaded; normal setup installs and uses Express 5.

## 2. Run locally (Windows PowerShell)

Open PowerShell in the extracted `UniversityChaos` folder:

```powershell
node --version
npm install
Copy-Item .env.example .env
npm run seed
npm start
```

Open **http://localhost:3000**.

`npm start` creates the SQLite database and seeds it automatically when the database is empty. `npm run seed` is also safe to run repeatedly; it does not duplicate records in an already seeded database. To restore the original organizer dataset from scratch, stop the server and delete `data\university-chaos.sqlite` (and its `-wal` / `-shm` files, if present), then run `npm run seed` again.

Set a unique long `JWT_SECRET` in `.env` before using the portal beyond a local demonstration. The included value is only a local-development example.

## 3. Demo accounts

| Role / purpose | Login ID | Password | Notes |
|---|---|---|---|
| Administrator | `ADMIN-001` | `Admin@123` | Full admin dashboard access |
| Student | `FA24-BCS-001` | `Student@123` | Ayesha Malik · semester 6 · fee paid |
| Student | `FA24-BCS-002` | `Student@123` | Hamza Qureshi · semester 6 · paid · seat-race demo |
| Student | `FA24-BCS-003` | `Student@123` | Sana Iqbal · semester 6 · fee unpaid |
| Student | `FA24-BAI-002` | `Student@123` | Bilal Ahmed · 17 existing credit hours · credit-limit test |
| Student | `FA25-BCS-001` | `Student@123` | Maryam Aslam · semester 4 · registration window seeded closed |
| Student / fee defaulter | `FA25-BCS-002` | `Student@123` | Noor Fatima · fee unpaid · defaulter flag |
| Teacher (optional role) | `TCH-001` | `Teacher@123` | Can access the staff exam-creation API |

All user records are synthetic. The database stores salted `scrypt` password hashes, not the plaintext passwords in the source ZIP.

## 4. Suggested live demonstration

1. Sign in as `ADMIN-001`, open **Registration & reports**, and open the semester 6 registration window. The admin action begins a seven-day demonstration window so the seeded January schedule can be demonstrated on the hackathon machine's current date.
2. Sign in as Ayesha (`FA24-BCS-001`). Her fee is already paid. In **Course registration**, `CSC363` has 3 total seats and 2 already occupied, so only one seat remains. Register for it.
3. Sign in as Hamza (`FA24-BCS-002`) and request `CSC363`. The system places him on the waitlist instead of overbooking the course.
4. Sign back in as Ayesha and drop `CSC363` from **My courses**. The first waitlisted student is promoted automatically, and an in-app notification is created.
5. Sign in as Sana (`FA24-BCS-003`) and try registering before paying. The API rejects the request because the current semester challan is unpaid. Pay the simulated challan, copy its generated verification code, then use **Verify challan** to verify the university record.
6. As admin, open **Exams & date sheet**. The seeded room and same-semester clashes are intentionally visible. Resolve the conflicts by editing date, time or room; only then can the date sheet be published.
7. Sign back in as Ayesha. Her `CSC361` Web Engineering MCQ quiz is seeded as open. Start it, answer questions, refresh to show answer recovery, submit, then publish its result from the admin page to make it visible in **Results & CGPA**.

## 5. Dataset used

The supplied `UniversityChaos_Dataset.zip` is retained under `data/` (CSV and JSON source files). The seed routine imports the JSON records and resolves relationships by roll number and course code.

| Dataset component | Imported records |
|---|---:|
| Users | 202 (200 students, 1 admin, 1 teacher) |
| Spring 2027 challans | 200 (151 paid, 42 generated/unpaid, 7 rejected) |
| Courses | 24 |
| Existing registrations | 77 |
| Registration windows | 4 |
| Registration slots | 200 |
| Date-sheet exams | 24 |
| Online MCQ exams | 3 × 10 questions |
| Published historical results | 4,220 |
| Expected CGPA reference rows | 200 (used by tests) |
| Challan verification reference cases | 22 (used by tests) |

The source data deliberately includes a small-seat Cloud Computing course (`CSC363`, 3 seats, 2 filled), Mobile App Development (`CSC366`, 5 seats, 1 filled), and Entrepreneurship (`CSC485`, 4 seats, none filled). The date sheet includes intentional room and same-semester overlap cases. Quiz availability is calculated relative to the seed time, as defined in the dataset README.

## 6. Features implemented

### Authentication and access control

- Login by roll number or email.
- Salted password hashes using Node's built-in `crypto.scrypt`.
- Signed 12-hour JWT session with a server-side session record and revocation on logout.
- Student/admin route guards and API role checks.
- Password hashes are not returned by the API.

### Fee portal and challan fraud checks

- Student's current semester challan, due date, amount and payment state.
- Simulated payment only; no real bank or payment gateway is used.
- Unique verification code on paid records.
- Atomic status update prevents a second payment.
- Public challan verification distinguishes `GENUINE_PAID`, `INVALID_CODE`, `UNPAID`, `REJECTED` and `NOT_FOUND`.
- Admin challan list, search, pagination and rejection workflow.

### Fair course registration

- Semester-specific course catalogue, remaining seats and credit hours.
- Registration is validated server-side against fee state, window, semester, duplicate registration and the 18-credit-hour maximum.
- `BEGIN IMMEDIATE` transaction plus conditional `UPDATE ... WHERE enrolledCount < totalSeats` reserves seats without a read-then-write race.
- Full courses accept waitlist entries; dropping a confirmed course promotes the oldest waitlisted student inside the same transaction.
- Course, student and challan lists are paginated; frequently used fields are indexed.
- Login and registration endpoints have in-memory rate limits.

### Examination and results

- Seeded date sheet and editable exam entries.
- Room overlap and same-semester student overlap detection; publishing is blocked until conflicts are resolved.
- Personalized date sheet uses registered courses and marks unpaid fee cases as blocked.
- Ten-question seeded online MCQ exams, server-owned opening/closing times, server-side start and expiry, saved answers, resume after refresh, one attempt and automatic grading.
- Answer keys are never included in student exam responses.
- Admin result publication, result CSV export, published marks, grading scale, semester GPA and cumulative credit-weighted CGPA.

### Admin and registration-day resilience

- Summary metrics for students, paid/unpaid challans, registrations and course occupancy.
- Course create/edit (credit hours and seat capacity), student search, registration reporting and CSV export.
- Registration window open/close controls.
- Loading feedback, friendly errors, responsive navigation and phone-sized layouts.
- Three load-handling techniques from the brief are implemented: pagination, database indexes and API rate limiting. The student view also displays the dataset's assigned registration slot.

## 7. Tests and load demonstration

Run all automated tests:

```powershell
npm test
```

Or run groups independently:

```powershell
npm run test:unit
npm run test:integration
npm run load-test
```

**Verified in the delivered build:**

- 9 service/unit tests pass, including all 22 organizer challan verification cases and expected CGPA comparisons for all 200 students.
- 2 HTTP integration tests pass, covering login, authorization, student dashboard, admin dashboard, challan verification, exam answer-key isolation and concurrent registrations.
- The load-test script creates an isolated temporary SQLite fixture, sends **50 concurrent HTTP registration requests** through the same production route/service, then checks the database count. Expected and tested result:

```text
Concurrent requests:       50
Course seat capacity:      5
Confirmed registrations:   5
Waitlisted requests:       45
Database enrolled count:   5
PASS — exactly 5 students received seats; 45 were safely waitlisted.
```

The isolated load-test fixture is deliberately separate from the organizer's demo data, so the test does not consume actual demo course seats or change seeded student records.

## 8. Project structure

```text
UniversityChaos/
├── backend/
│   ├── app.js                     # Express API, auth and role middleware
│   ├── database.js                # SQLite schema, indexes and seed importer
│   ├── security.js                # scrypt password hashing and JWT signing
│   ├── index.js                   # application entry point
│   ├── seed.js                    # repeatable database seed command
│   ├── mini-express.js            # offline fallback when Express is unavailable
│   ├── services/portal-service.js # testable business rules and transactions
│   ├── tests/                     # unit and HTTP integration tests
│   └── scripts/load-test.js       # 50-request concurrency test
├── frontend/
│   ├── index.html
│   ├── styles.css
│   └── app.js                     # vanilla JavaScript interface
├── data/                          # organizer dataset CSV/JSON and generated SQLite DB
├── screenshots/                   # screenshot capture checklist
├── .env.example
├── package.json
└── README.md
```

## 9. API highlights

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/login` | Login and issue JWT |
| GET | `/api/auth/me` | Current account |
| GET | `/api/fees/my-challan` | Student's current challan |
| POST | `/api/fees/pay/:challanNumber` | Simulated payment |
| POST | `/api/fees/verify` | Public challan verification |
| GET | `/api/courses` | Paginated semester courses |
| POST | `/api/registrations` | Atomic registration / waitlist |
| DELETE | `/api/registrations/:id` | Drop course and promote queue |
| GET | `/api/exams/datesheet/my` | Personalized date sheet |
| POST | `/api/exams/:id/start` | Start one MCQ attempt |
| POST | `/api/exams/:id/answer` | Save an answer |
| POST | `/api/exams/:id/submit` | Submit and grade attempt |
| GET | `/api/results/cgpa` | GPA / CGPA and grading scale |
| GET | `/api/admin/stats` | Admin summary metrics |
| PATCH | `/api/admin/window` | Open / close registration |
| PATCH | `/api/admin/datesheet/publish` | Validate and publish date sheet |
| PATCH | `/api/admin/results/publish` | Publish exam results |

## 10. Known limitations / next improvements

- This is a local competition demonstration, not a production deployment sized for 8,000 concurrent users. The 50-request test proves the seat-capacity invariant for the tested SQLite/API setup; it is not a benchmark of 8,000-user throughput.
- The registration-slot assignment is displayed to students but is not currently enforced as an access gate. Pagination, database indexes and rate limiting are the implemented load-handling techniques.
- Rate-limit counters are in memory and reset when the process restarts. A multi-instance deployment would need shared rate-limit storage.
- SQLite uses synchronous access in this compact local build. A larger production environment should add a connection/worker strategy, monitoring, backups and a horizontally scalable database.
- Payment is intentionally simulated to comply with the competition brief. No card or bank details are collected.
- Email/SMS, QR challan generation, downloadable PDF slips and real-time socket seat updates are not included; they are optional extensions in the brief.

## 11. Submission note

The competition brief asks for a ZIP named `TeamID_UniversityChaos.zip`, containing `backend/`, `frontend/`, `screenshots/` (at least eight real application captures), `.env.example` and this README. This project archive includes a screenshot checklist in `screenshots/README.md`, but not fabricated captures: take and add at least eight genuine screenshots after running the site in your Windows browser before submitting to the judges. Do not include `node_modules`, `.env`, secrets or the generated SQLite database in the submitted archive. The source dataset files are included under `data/` so the judges can reseed locally.
