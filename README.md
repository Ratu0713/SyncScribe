# SyncScribe

A real-time collaborative code editor. Several people open the same project, edit the same files at the same time, see each other's cursors live, and keep working when the connection drops. Changes merge automatically using CRDTs ([Yjs](https://yjs.dev)), with no central server deciding the order of edits.

Built as a final year project.

<!--
Add screenshots here, for example:
![Workspace](docs/screenshots/workspace.png)
-->

## Contents

1. [What is done so far](#what-is-done-so-far)
2. [Tech stack](#tech-stack)
3. [How it works](#how-it-works)
4. [Folder structure](#folder-structure)
5. [How to use the website](#how-to-use-the-website)
6. [Run it on your computer](#run-it-on-your-computer)
7. [Environment variables](#environment-variables)
8. [Deploy to AWS](#deploy-to-aws-ecr--ecs)
9. [API overview](#api-overview)
10. [Security notes](#security-notes)
11. [Known limits](#known-limits)
12. [Roadmap](#roadmap)

---

## What is done so far

| Part | What it covers | Status |
|---|---|---|
| 1 | Repository setup, Vite + React frontend, Node + Express backend, ES modules | Done |
| 2 | Core real-time editor: CodeMirror 6, Yjs, WebSocket sync server, live cursors, presence list, one live document per file, syntax highlighting by file type | Done |
| 3 | Offline-first: browser storage (IndexedDB) per file, auto-reconnect with heartbeat, connection badge, MongoDB persistence, saved file tree, offline create / rename / delete that syncs later | Done |
| 4A | Accounts: register, 6-digit email verification code, login with JWT, login required on every REST route and every WebSocket | Done |
| 4B | Rooms: create or join with a random code, 2-hour code rule, members only | Done |
| 4C | Projects inside a room: the owner creates or picks the project, can switch it later | Done |
| 4D | File explorer: create, rename, delete files and folders, right-click menu, live updates for everyone | Done |
| 4E | Hosts and permissions: file / folder host, access requests, 6h / 12h access, revoke, host handover, notifications, activity log | Done |
| Deploy | Dockerfiles, docker-compose, nginx, AWS ECR + ECS (Fargate) setup | Done |
| UI | "Midnight Indigo" design with a dark / light mode toggle | Done |
| 5 | Chat, inline comments, suggest-edit mode | Not started |
| 6 | AI conflict explainer | Not started |
| 7 | Tombstone cleanup (CRDT memory) | Not started |
| 8 | CRDT vs OT benchmarks, automated tests, report, ZIP download | Not started |

### Features in detail

**Editing**
- Live co-editing with remote cursors, selections and a "who is here" list
- Syntax highlighting chosen from the file extension (JS, TS, JSON, Markdown and more)
- Every file is its own live document, so editing one file never affects another
- Read-only editor for files you may not change, switching live when access changes

**Offline**
- Keep typing without a connection: changes are stored in the browser and merged when you reconnect
- The file tree is cached, and creating, renaming and deleting files offline is queued and sent later
- A badge shows Online, Syncing or Offline

**Accounts and rooms**
- Register with name, email and password; confirm the email with a 6-digit code
- Create a room (you become the owner) or join one with a code
- Only room members can open the room's project, over REST and over the live connection

**Files and permissions**
- Whoever creates a file or folder is its **host**
- Everyone else can read it; to edit they send a request
- The host approves for **6 or 12 hours**, or denies, and can end access early
- A grant on a folder covers everything inside it
- Access ends automatically; the editor becomes read-only by itself at that moment
- If a host leaves the room, their files move to the first person who was ever granted access, otherwise to the earliest member
- A notification bell and an activity log record requests, approvals, expiries and host changes

---

## Tech stack

| Area | Tools |
|---|---|
| Frontend | React, Vite, React Router, CodeMirror 6, Yjs (`y-codemirror.next`, `y-protocols`, `y-indexeddb`), axios, `idb-keyval`, lucide-react |
| Backend | Node.js, Express 5, `ws` (WebSocket), Yjs, Mongoose, JSON Web Tokens, bcryptjs, Nodemailer, express-rate-limit |
| Database | MongoDB (local container, or MongoDB Atlas in the cloud) |
| Language | JavaScript (ES modules) on both sides |
| Packaging | Docker, docker-compose, nginx |
| Cloud | AWS ECR, ECS on Fargate, Application Load Balancer, Systems Manager Parameter Store / Secrets Manager, CloudWatch |

---

## How it works

```
Browser ──► Load balancer / nginx
              ├── /api/*  ──► Express REST API  ─┐
              ├── /ws     ──► WebSocket (Yjs)    ├──► MongoDB
              └── /*      ──► React app (static) ─┘
```

- **Text editing** goes over a WebSocket. Each file is a Yjs document named `<projectId>:<fileId>`. Edits are applied locally first, then sent as small updates, and every client converges to the same text.
- **Everything else** (login, rooms, file tree, permissions) uses the REST API.
- **Live updates** of the tree, access changes and notifications arrive over a Server-Sent Events stream, one per open project.
- **Permissions are enforced on the server**, in the REST routes and on every Yjs write. The interface only mirrors the decision.
- **Persistence:** every Yjs update is stored in MongoDB, so documents survive a server restart.

---

## Folder structure

Files marked *(planned)* exist as empty placeholders for later parts.

```
syncscribe/
├── README.md
├── docker-compose.yml          # mongo + backend + frontend
├── .env.example                # settings for docker-compose
├── deploy/
│   └── ecs/
│       ├── backend-task-def.json
│       └── frontend-task-def.json
├── docs/                       # architecture notes, report (to be written)
├── benchmarks/                 # CRDT vs OT study (planned)
├── tests/                      # automated tests (planned)
│
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   ├── .env.example
│   └── src/
│       ├── server.js           # starts HTTP + WebSocket + database
│       ├── app.js              # Express setup and route order
│       ├── config/
│       │   └── env.js          # reads and checks settings
│       ├── models/             # User, EmailVerification, Room, Project, File,
│       │                       # AccessGrant, AccessRequest, Notification, ActivityLog
│       ├── routes/
│       │   ├── auth.routes.js          # register, verify, login
│       │   ├── room.routes.js          # rooms, codes, projects
│       │   ├── file.routes.js          # files, folders, live-update stream
│       │   ├── permission.routes.js    # access requests, grants, notifications
│       │   └── ai.routes.js            # (planned)
│       ├── middleware/
│       │   ├── authMiddleware.js       # login check
│       │   ├── roomAccess.js           # room membership check
│       │   └── permissionGuard.js      # host-only actions
│       ├── services/
│       │   ├── authService.js          # tokens
│       │   ├── emailService.js         # sends the verification email
│       │   ├── verificationService.js  # code creation and checking
│       │   ├── roomService.js          # room codes, projects, who is online
│       │   ├── permissionService.js    # requests, grants, host handover
│       │   ├── accessCheck.js          # "can this person edit this file?"
│       │   ├── accessSweeper.js        # announces access that just ended
│       │   ├── accessBus.js            # lets modules signal each other
│       │   ├── notificationService.js
│       │   ├── activityLogService.js
│       │   └── llmService.js           # (planned)
│       └── collab/
│           ├── syncServer.js           # Yjs WebSocket server
│           ├── persistence.js          # saves Yjs updates in MongoDB
│           ├── readOnlyEnforcer.js     # blocks writes without access
│           ├── treeEvents.js           # live-update stream
│           └── tombstoneGC/            # (planned)
│
└── frontend/
    ├── Dockerfile
    ├── nginx.conf              # serves the app, forwards /api and /ws
    ├── index.html
    ├── vite.config.js
    ├── package.json
    └── src/
        ├── main.jsx
        ├── App.jsx             # routes
        ├── styles/
        │   └── theme.css       # dark and light colors, shared styles
        ├── context/
        │   ├── AuthContext.jsx
        │   └── ThemeContext.jsx
        ├── pages/
        │   ├── Login.jsx
        │   ├── Register.jsx
        │   ├── VerifyEmail.jsx
        │   ├── Dashboard.jsx   # "Your rooms"
        │   └── Workspace.jsx   # the editor screen
        ├── components/
        │   ├── auth/           # layout and route guards
        │   ├── common/         # connection badge, theme toggle
        │   ├── communication/  # presence list (chat and comments planned)
        │   ├── editor/         # CodeEditor
        │   ├── permissions/    # notification bell, access dialog
        │   ├── room/           # room panel, project picker
        │   └── sidebar/        # file tree, toolbar, host / read-only bar
        ├── collab/
        │   ├── yjsProvider.js  # live connection, reconnect, heartbeat
        │   └── offlineStore.js # browser copy of each document
        ├── hooks/
        │   ├── useConnectionStatus.js
        │   └── usePermissions.js
        ├── services/           # API calls, saved tree, offline queue, live events
        └── utils/              # tree builder, language loader, time helpers
```

---

## How to use the website

### 1. Create an account

1. Open the site and choose **Create an account**.
2. Enter your name, email and a password of at least 8 characters.
3. A 6-digit code is emailed to you. Enter it on the **Check your email** page.
   - The code works for 10 minutes and allows 5 wrong tries.
   - **Resend code** is available after 60 seconds.
4. After verifying you are logged in. Next time, use **Log in**. If you never finished verifying, logging in sends a fresh code.

### 2. Create or join a room

On **Your rooms** you can:

- **Create a room:** give it a name. You become the room's owner.
- **Join a room:** enter the 8-character code (like `K7QM-2XPD`) the owner gave you.

You always see the rooms you belong to, so you do not need the code again after the first time.

### 3. Set up the project (owner)

A new room starts with no project. As the owner you either:

- **create a new project**, or
- **choose one of your existing projects**.

Members can only wait until you choose. You can switch projects later from **Room → Change project**; everyone in the room is moved to the new project.

### 4. Invite people (owner)

Press **Invite** (or **Room** in the left rail) to see the room code.

- A new code is valid for **2 hours** if nobody uses it. The 2 hours restart when someone joins or the last joiner leaves.
- While at least one member is in the room, the code is **in use** and cannot be replaced.
- When the code has expired and nobody is in the room, **Generate new code** becomes available.
- Anyone who has joined stays a member. The code is only needed to join.

### 5. Work in the workspace

| Area | What it does |
|---|---|
| Header | Room / project / file path, the Online badge, who is here, notifications, **Invite** (owner) |
| Left rail | Show or hide the explorer, open the room panel, switch dark / light mode, log out |
| Explorer | Your project's files and folders |
| Tabs | Open files; click `×` to close |
| Bar under the tabs | Who hosts this file and whether you can edit it |
| Editor | The shared document with other people's cursors |
| Status bar | Connection state, language, Read-only or Editing |

### 6. Files and folders

- **New file / New folder:** the icons above the explorer, or right-click.
  - A new item goes inside the selected folder; with nothing selected it goes at the top level.
- **Rename:** double-click the name, or select it and press `F2`. Press `Enter` to confirm, `Esc` to cancel.
- **Delete:** right-click → **Delete**, or select and press `Delete`. Deleting a folder deletes everything inside it.
- You can only rename or delete items you host. A folder can only be deleted if you host everything inside it.

### 7. Editing files you do not host

Files hosted by someone else are marked **Read-only**.

1. Open the file and press **Request edit access** (or right-click → **Request access**).
2. The host sees the request in their notification bell and chooses **Allow 6h**, **Allow 12h** or **Deny**.
3. When allowed, your editor becomes writable straight away. The tree shows how much time is left (for example `5h left`).
4. When the time ends the editor turns read-only again on its own, and you get a notification. Ask again if you still need it.

Hosts can open **Manage access** (right-click a file) to answer requests and **End access** early. Access to a folder covers everything inside it.

If a host leaves the room, their files pass to the first person who was ever granted access to them, otherwise to the earliest member. The new host gets a notification.

### 8. Working offline

- If the connection drops, keep typing. The badge shows **Offline**, and your changes are saved in the browser.
- When the connection returns, changes sync automatically and merge with everyone else's.
- You can create, rename and delete files offline; these show a **Syncing** tag until they reach the server.
- If your access to a file ended while you were offline, those edits are not accepted when you reconnect.

### 9. Light and dark mode

Use the sun / moon button (top right on the login pages, in the header of **Your rooms**, and at the bottom of the left rail in the workspace). Your choice is remembered in the browser.

---

## Run it on your computer

### Option A: Docker (easiest)

Requirements: Docker Desktop.

```bash
# 1. In the project folder, create the settings file
cp .env.example .env
# open .env and set JWT_SECRET (see below)

# 2. Build and start everything
docker compose up --build -d

# 3. Check that all three services are healthy
docker compose ps
```

Open <http://localhost:8080>.

Make a secret for `JWT_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Without `SMTP_USER` and `SMTP_PASS`, verification codes are printed in the backend log instead of emailed:

```bash
docker compose logs -f backend
```

Stop with `docker compose down` (keeps your data) or `docker compose down -v` (also deletes the database).

### Option B: Development mode

Requirements: Node.js 22 or newer, and MongoDB (running locally, or an Atlas connection string).

```bash
# Backend
cd backend
npm install
cp .env.example .env      # then fill in the values
npm run dev               # or: node src/server.js

# Frontend (second terminal)
cd frontend
npm install
npm run dev
```

Open <http://localhost:5173>. In this mode the frontend forwards `/api` to the backend on port 5000 and connects to the WebSocket on `ws://localhost:5000`.

---

## Environment variables

### Backend

| Variable | Meaning | Example |
|---|---|---|
| `PORT` | Server port | `5000` |
| `MONGO_URI` | MongoDB connection string | `mongodb://127.0.0.1:27017/syncscribe` |
| `JWT_SECRET` | Secret for login tokens, at least 32 characters | long random text |
| `JWT_EXPIRES_IN` | How long a login lasts | `7d` |
| `CLIENT_ORIGIN` | Address the site is served from | `http://localhost:5173` |
| `TRUST_PROXY` | Set to `1` when behind nginx or a load balancer | `1` |
| `NODE_ENV` | `production` requires the SMTP settings | `development` |
| `SMTP_USER` | Gmail address that sends the codes | `you@gmail.com` |
| `SMTP_PASS` | Gmail **app password** (16 characters), not your normal password | `abcd efgh ijkl mnop` |
| `MAIL_FROM` | Sender shown in the email | `SyncScribe <you@gmail.com>` |
| `ROOM_CODE_TTL_MINUTES` | Testing only: shortens the 2-hour code window | `1` |
| `ACCESS_HOUR_MS` | Testing only: length of one "hour" of access in milliseconds | `10000` |

Never commit `.env`. The two testing variables must stay unset in real use.

### Frontend

| Variable | Meaning |
|---|---|
| `VITE_WS_URL` | Optional. Use a different WebSocket address. Normally not needed. |

### docker-compose (`.env` in the project root)

`JWT_SECRET`, `APP_ENV`, `CLIENT_ORIGIN`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. See `.env.example`.

---

## Deploy to AWS (ECR + ECS)

Short version. Use one region for everything and replace the `<PLACEHOLDERS>`.

1. **Database:** create a MongoDB Atlas cluster and keep the connection string.
2. **ECR:** create two repositories, `syncscribe-backend` and `syncscribe-frontend`, and push both images:

   ```bash
   aws ecr get-login-password --region <REGION> | docker login --username AWS --password-stdin <ACCOUNT_ID>.dkr.ecr.<REGION>.amazonaws.com

   docker build --platform linux/amd64 -t syncscribe-backend ./backend
   docker tag syncscribe-backend:latest <ACCOUNT_ID>.dkr.ecr.<REGION>.amazonaws.com/syncscribe-backend:latest
   docker push <ACCOUNT_ID>.dkr.ecr.<REGION>.amazonaws.com/syncscribe-backend:latest

   docker build --platform linux/amd64 -t syncscribe-frontend ./frontend
   docker tag syncscribe-frontend:latest <ACCOUNT_ID>.dkr.ecr.<REGION>.amazonaws.com/syncscribe-frontend:latest
   docker push <ACCOUNT_ID>.dkr.ecr.<REGION>.amazonaws.com/syncscribe-frontend:latest
   ```

3. **Secrets:** store `MONGO_URI`, `JWT_SECRET` and `SMTP_PASS` in Parameter Store or Secrets Manager. With Secrets Manager, point to one key (`...:secret:NAME-SUFFIX:SMTP_PASS::`) or store the value as plain text. Otherwise the app receives JSON, not the bare value.
4. **Task definitions:** register `deploy/ecs/backend-task-def.json` and `deploy/ecs/frontend-task-def.json`.

   | | Container port | Environment |
   |---|---|---|
   | Backend | `5000` | `NODE_ENV=production`, `PORT=5000`, `JWT_EXPIRES_IN`, `CLIENT_ORIGIN`, `TRUST_PROXY=1`, `SMTP_USER`, `MAIL_FROM` + secrets `MONGO_URI`, `JWT_SECRET`, `SMTP_PASS` |
   | Frontend | `80` | none |

5. **Load balancer:** one Application Load Balancer. Rules: path `/api/*` and `/ws` go to the backend target group (port 5000, health check `/api/health`); everything else goes to the frontend target group (port 80, health check `/`).
6. **Services:** two Fargate services in a cluster. Run **exactly one backend task** (see Known limits), with a public IP so it can reach the database and Gmail.
7. **HTTPS:** add a certificate and an HTTPS listener. Without HTTPS the login token travels unencrypted and the browser blocks the **Copy** button for the room code.

To publish a change, rebuild and push the image, then:

```bash
aws ecs update-service --cluster <CLUSTER> --service <SERVICE> --force-new-deployment --region <REGION>
```

If registration says the account was created but the email could not be sent, the reason is in CloudWatch (`/ecs/syncscribe-backend`) after the text `Could not send verification email`.

---

## API overview

All routes need a login (`Authorization: Bearer <token>`) except the first group.

**Open**

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/auth/register` | Create account and email a code |
| POST | `/api/auth/verify-email` | Check the code, log in |
| POST | `/api/auth/resend-code` | Send a new code |
| POST | `/api/auth/login` | Log in |
| GET | `/api/auth/me` | Who am I (needs a login) |

**Rooms and projects**

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/api/rooms` | List my rooms / create a room |
| POST | `/api/rooms/join` | Join with a code |
| GET | `/api/rooms/:id` | Room details (code only for the owner) |
| POST | `/api/rooms/:id/regenerate-code` | New code (owner, expired and empty room) |
| POST | `/api/rooms/:id/leave` | Leave a room |
| GET | `/api/rooms/:id/projects` | Owner's projects |
| POST | `/api/rooms/:id/project/create` | Create a project for this room |
| POST | `/api/rooms/:id/project/select` | Use an existing project |

**Files** (members of the room only)

| Method | Path | Purpose |
|---|---|---|
| GET / POST | `/api/projects/:pid/files` | List / create a file or folder |
| PATCH / DELETE | `/api/projects/:pid/files/:fileId` | Rename / delete (host only) |
| GET | `/api/projects/:pid/events` | Live-update stream (Server-Sent Events) |

**Permissions**

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/projects/:pid/access` | What I can do with each file |
| GET | `/api/projects/:pid/files/:fileId/access` | Access details for one file |
| POST | `/api/projects/:pid/access-requests` | Ask for edit access |
| POST | `/api/projects/:pid/access-requests/:id/approve` | Allow for 6 or 12 hours |
| POST | `/api/projects/:pid/access-requests/:id/deny` | Deny |
| DELETE | `/api/projects/:pid/files/:fileId/grants/:userId` | End someone's access |
| GET | `/api/projects/:pid/notifications` | My notifications |
| POST | `/api/projects/:pid/notifications/read` | Mark as read |

**Live editing:** WebSocket at `/ws?room=<projectId>:<fileId>&token=<login token>`.

---

## Security notes

- Passwords are hashed with bcrypt. Verification codes are stored only as keyed hashes, expire after 10 minutes and allow 5 attempts.
- Login tokens are signed (HS256) and checked on every REST call and every WebSocket connection.
- Login, code-resend and join attempts are rate limited.
- Only room members can reach a project. Strangers get "not found".
- Edit permission is checked on the server for every write, so changing the page in the browser does not help.
- The login token is passed in the URL for the WebSocket and the live-update stream (browsers cannot set headers there). nginx is set not to log those query strings; load balancer or error logs may still show them.
- The token is kept in `localStorage`. A cookie that scripts cannot read (`httpOnly`) would be the stronger production choice.
- Keep `.env` and cloud secrets out of Git.

---

## Known limits

- **Run one backend task.** Live documents, who is online and the live-update streams are kept in the server's memory, so two backend tasks would split people editing the same file. Scaling out needs Redis or similar.
- Every keystroke is stored as a small MongoDB document and these are not yet compacted, so storage grows over time (a free Atlas cluster fills up eventually).
- No password reset yet, and unverified accounts are not cleaned up.
- A room owner cannot leave, delete the room, remove members or hand over ownership.
- The room owner has no special power over other people's files.
- Edits made offline after access ended stay in that browser and are never merged.
- Gmail SMTP has a daily sending limit. Amazon SES is the next step if that matters.
- The file tree is mouse-first; arrow-key navigation is not built.

---

## Roadmap

- **Part 5:** side-panel chat, inline code comments that stay attached to the right line, suggest-edit mode (a way to propose changes to files you cannot edit)
- **Part 6:** AI conflict explainer: a plain-English explanation when two people edit the same place
- **Part 7:** tombstone cleanup: reduce CRDT memory use once every active client has seen a deletion
- **Part 8:** CRDT vs OT benchmarks, automated tests, project report, "Download project as ZIP"
