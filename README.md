# RP Musanze College FYP Portal

## Requirements
- Node.js 18+
- XAMPP MySQL running
- VS Code (recommended)

## Setup on Windows
1. Open this folder in VS Code.
2. In the terminal run: `npm install`
3. Copy `.env.example` to a new file named `.env`.
4. Check MySQL settings in `.env`. Typical XAMPP defaults are `DB_HOST=localhost`, `DB_USER=root`, `DB_PASSWORD=`. If your MySQL root account has a password, enter it.
5. Run `npm run setup:db` to create the database and tables from Node.js.
6. Run `npm run seed:admin` to create the first admin account.
7. Run `npm run dev`.
8. Open `http://localhost:3000`.

## Initial administrator
The username, email and password are read from `.env`:
- Username: `admin`
- Email: `admin@rpmusanze.ac.rw`
- Password: `ChangeMe@12345`

Change `ADMIN_PASSWORD` in `.env` before using the system beyond local testing. Do not share `.env`.

## Included
- Student registration with a database-driven Program/Option dropdown.
- Gender selection and password confirmation.
- Login by username, registration number or email.
- Role-based student, supervisor and admin dashboards.
- Admin program management; active programs appear automatically on student registration.
- Project submission and live search of existing project proposals.
- Admin project list and supervisor assignment.
- Responsive Bootstrap interface with dark navy, green, gold, blue and white palette.
- Sticky footer that stays at the bottom on short pages.
- MySQL-backed sessions.

## Important
This is a starter implementation. Before production use, add CSRF protection, password reset/email verification, stronger account administration, full audit logging, backups, HTTPS, rate limiting and thorough testing. The current live search is a keyword similarity aid, not an automated plagiarism detector. The starter supervisor dashboard displays assignments; review/feedback workflow should be expanded and tested before academic deployment.
