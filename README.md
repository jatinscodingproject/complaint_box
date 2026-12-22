# Complain Box - Sri Lanka MSISDN portal (Node.js + EJS + MySQL)

## Run
Needs Node.js 22.13 or newer and MySQL 8 (MariaDB 10.6+ also works).

1. Start MySQL (XAMPP, WAMP or MySQL Server).
2. Put your MySQL user and password in `.env` (DB_USER, DB_PASSWORD).
3. Run:

        npm install
        npm run demo     # optional: sample data for testing
        npm start        # http://localhost:3000

The database and tables are created on first start.

On a server, use a separate MySQL user instead of root:

    CREATE DATABASE complain_box CHARACTER SET utf8mb4;
    CREATE USER 'complain'@'localhost' IDENTIFIED BY 'choose-a-password';
    GRANT ALL PRIVILEGES ON complain_box.* TO 'complain'@'localhost';

## Moving data from the SQLite version
Before `npm run demo` or adding anything, copy the old `data/portal.db`
into `data/` here and run `npm run migrate`.
Logins are not copied; they come from `.env`.

## Logins
| Role  | Username | Password  | Can do |
|-------|----------|-----------|--------|
| Admin | admin    | Admin@123 | Everything |
| User  | user     | User@123  | Overview, check numbers, add complaints |

The user cannot remove complaints or open the API page.

To use your own, set ADMIN_USER, ADMIN_PASS, STAFF_USER and STAFF_PASS
**before the first start** (each account is created once).

## Results
| Number in bad list | Status   | Message              |
|--------------------|----------|----------------------|
| No                 | GOOD     | Customer is good     |
| 1-2 complaints     | BAD      | Customer is not good |
| 3 or more          | VERY_BAD | Customer is not good |

## API
The key is shown on the API page after login. Send it as the X-API-Key header.

    curl -H "X-API-Key: KEY" "http://localhost:3000/api/v1/check?msisdn=0771234567"

## Settings (edit the .env file, then restart)
PORT, ADMIN_USER, ADMIN_PASS, STAFF_USER, STAFF_PASS, API_KEY, SESSION_SECRET, VERY_BAD_AT, DB_FILE

## Before going live
- Change both default passwords.
- Use HTTPS, then set COOKIE_SECURE=1 and TRUST_PROXY=1 (behind nginx).
- Sessions are kept in memory: a restart logs users out. Use a session store for heavier use.
- Back up the MySQL database (mysqldump).
- You are storing customer phone numbers and judgements about them. Check your
  duties under Sri Lanka's Personal Data Protection Act.
- The operator name comes from the number prefix only.
"# complaint_box" 
