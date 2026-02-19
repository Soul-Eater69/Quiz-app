# QuizLive — Real-Time Quiz App

A full-stack real-time quiz application built with **Node.js**, **Express**, **Socket.io**, **MongoDB**, and **React**.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [System Design Decisions](#system-design-decisions)
3. [Project Structure](#project-structure)
4. [Data Models](#data-models)
5. [API Reference](#api-reference)
6. [Socket Events](#socket-events)
7. [Quiz Lifecycle](#quiz-lifecycle)
8. [Rejoin Flow](#rejoin-flow)
9. [Scoring Formula](#scoring-formula)
10. [Getting Started](#getting-started)
11. [Environment Variables](#environment-variables)

---

## Architecture Overview

```
┌──────────────────────────────────────────────────────────────────┐
│                         Clients (React)                          │
│   Admin Browser          Student Browser(s)                      │
│   ─────────────          ───────────────────                     │
│   REST: create quiz      REST: login / register                  │
│   REST: open lobby       Socket: JOIN_QUIZ (with JWT)            │
│   REST: start quiz       Socket: SUBMIT_ANSWER                   │
│   Socket: view live      Socket: receive events                  │
└───────────────┬──────────────────────────┬───────────────────────┘
                │ HTTP / WebSocket          │ HTTP / WebSocket
┌───────────────▼──────────────────────────▼───────────────────────┐
│                     Node.js + Express Server                      │
│                                                                   │
│  ┌─────────────────┐    ┌─────────────────────────────────────┐  │
│  │   REST Router   │    │         Socket.io                   │  │
│  │  /api/auth      │    │  Auth middleware (JWT handshake)     │  │
│  │  /api/quiz      │    │  JOIN_QUIZ, SUBMIT_ANSWER handlers   │  │
│  └────────┬────────┘    └──────────────┬──────────────────────┘  │
│           │                            │                         │
│           └────────────┬───────────────┘                         │
│                        │                                         │
│           ┌────────────▼────────────────┐                        │
│           │       SessionManager        │                        │
│           │  (in-memory quiz state)     │                        │
│           │  Map<roomCode → QuizSession>│                        │
│           │  Server-side question timer │                        │
│           │  Leaderboard calculation    │                        │
│           └────────────┬────────────────┘                        │
│                        │                                         │
└────────────────────────┼─────────────────────────────────────────┘
                         │ Mongoose ODM
                ┌────────▼─────────┐
                │     MongoDB      │
                │  users           │
                │  quizzes         │
                │  submissions     │
                └──────────────────┘
```

---

## System Design Decisions

### 1. Server-Side Timer (Security)

The question countdown runs **on the server**, not the client. When a question starts:

- The server records `questionStartTime = Date.now()`
- A `setTimeout` fires after `question.timeLimit` seconds and calls `advanceQuestion()`
- The client receives `startTime` and `timeLimit` and recomputes the countdown locally **for display only**

This prevents any client from submitting answers after time expires by manipulating the local clock.

### 2. In-Memory Session State (`SessionManager`)

All live quiz state is stored in a `Map<roomCode → QuizSession>` on the server. Each `QuizSession` holds:

- The full question list **including correct answers** (never sent to clients)
- A `Map<userId → Participant>` tracking score, answers, socketId, and connection state
- References to the active `setTimeout` for the current question

**Why not the database?** Quiz sessions are transient, high-write (leaderboard updates on every answer), and need sub-millisecond reads. MongoDB would add unnecessary latency. Results are **persisted to MongoDB asynchronously** when the quiz ends.

> **Production note:** In a multi-server deployment, replace this Map with Redis using the same API shape.

### 3. JWT Authentication for Both REST and WebSocket

- REST calls carry `Authorization: Bearer <token>` headers
- Socket connections pass the token in `socket.handshake.auth.token`
- The socket middleware verifies the JWT before accepting the connection — no unauthenticated sockets

### 4. Correct Answer Never Sent to Client During Active Quiz

The `currentQuestionForClient()` method strips `correctOption` before broadcasting `QUESTION_START`. The correct answer is only revealed via `QUESTION_END` after the timer expires.

### 5. Leaderboard Recalculated on Every Answer

When a student submits an answer:
1. Server validates and scores it immediately
2. `ANSWER_RESULT` is sent privately to the answering student
3. `LEADERBOARD_UPDATE` is broadcast to the whole room

This gives real-time feedback without polling.

---

## Project Structure

```
Quiz-app/
├── package.json              # Root scripts (dev, install:all)
├── .gitignore
├── README.md
│
├── server/
│   ├── package.json
│   ├── .env.example
│   └── src/
│       ├── index.js              # Express + Socket.io setup, server entry
│       ├── config/
│       │   └── db.js             # MongoDB connection
│       ├── models/
│       │   ├── User.js           # username, email, passwordHash, role
│       │   ├── Quiz.js           # title, roomCode, status, questions[]
│       │   └── Submission.js     # persisted quiz results per participant
│       ├── middleware/
│       │   └── auth.js           # JWT authenticate, requireAdmin, verifyToken
│       ├── routes/
│       │   ├── auth.js           # POST /register, POST /login, GET /me
│       │   └── quiz.js           # Quiz CRUD + lifecycle endpoints
│       ├── services/
│       │   └── SessionManager.js # In-memory quiz state, timers, leaderboard
│       └── socket/
│           └── handlers.js       # Socket event handlers (join, answer, disconnect)
│
└── client/
    ├── package.json
    ├── vite.config.js
    ├── index.html
    └── src/
        ├── main.jsx
        ├── App.jsx               # Routes + SocketProvider wrapper
        ├── index.css             # Global dark-theme CSS
        ├── api/
        │   └── axios.js          # Axios instance with JWT interceptor
        ├── contexts/
        │   ├── AuthContext.jsx   # login, register, logout, user state
        │   └── SocketContext.jsx # Socket.io connection, re-connects on token change
        ├── pages/
        │   ├── Login.jsx
        │   ├── Register.jsx
        │   ├── AdminDashboard.jsx  # List quizzes, open lobby, start quiz
        │   ├── CreateQuiz.jsx      # Build quiz with questions editor
        │   ├── QuizRoom.jsx        # Lobby + active quiz (socket-driven)
        │   └── Results.jsx         # Final leaderboard after quiz
        └── components/
            ├── QuestionCard.jsx  # Question + 4 options + answer feedback
            ├── Timer.jsx         # SVG ring countdown synced to server startTime
            └── Leaderboard.jsx   # Ranked participant list
```

---

## Data Models

### User

| Field        | Type     | Notes                          |
|--------------|----------|--------------------------------|
| `username`   | String   | Unique, 3–30 chars             |
| `email`      | String   | Unique, lowercase              |
| `passwordHash` | String | bcrypt hash (never in responses) |
| `role`       | String   | `admin` or `student`           |

### Quiz

| Field         | Type       | Notes                                    |
|---------------|------------|------------------------------------------|
| `title`       | String     | Display name                             |
| `description` | String     | Optional                                 |
| `createdBy`   | ObjectId   | Ref to User                              |
| `roomCode`    | String     | 6-char uppercase, unique                 |
| `status`      | String     | `draft → waiting → active → finished`   |
| `questions`   | Array      | Embedded question documents              |
| `startedAt`   | Date       |                                          |
| `finishedAt`  | Date       |                                          |

**Embedded Question:**

| Field           | Type     | Notes                          |
|-----------------|----------|--------------------------------|
| `text`          | String   |                                |
| `options`       | [String] | Exactly 4                      |
| `correctOption` | Number   | Index 0–3, **server-side only** |
| `timeLimit`     | Number   | Seconds (default 30)           |
| `points`        | Number   | Base points (default 100)      |

### Submission

One document per participant per quiz, written when the quiz ends.

| Field        | Type     | Notes                          |
|--------------|----------|--------------------------------|
| `quizId`     | ObjectId |                                |
| `userId`     | ObjectId |                                |
| `answers`    | Array    | Per-question result details    |
| `totalScore` | Number   |                                |
| `rank`       | Number   |                                |

---

## API Reference

All endpoints are prefixed with `/api`.

### Auth

| Method | Path              | Auth     | Body                            | Description              |
|--------|-------------------|----------|---------------------------------|--------------------------|
| POST   | `/auth/register`  | None     | `{username, email, password, role}` | Register new user    |
| POST   | `/auth/login`     | None     | `{email, password}`             | Login, returns JWT       |
| GET    | `/auth/me`        | Bearer   | —                               | Get current user         |

### Quiz

| Method | Path                          | Auth     | Description                              |
|--------|-------------------------------|----------|------------------------------------------|
| POST   | `/quiz`                       | Admin    | Create quiz with questions               |
| GET    | `/quiz`                       | Admin    | List admin's quizzes                     |
| GET    | `/quiz/:id`                   | Bearer   | Get quiz (answers stripped for students) |
| PUT    | `/quiz/:id`                   | Admin    | Update quiz (draft only)                 |
| POST   | `/quiz/:id/open`              | Admin    | Open lobby, create in-memory session     |
| POST   | `/quiz/:id/start`             | Admin    | Start quiz, trigger question loop        |
| GET    | `/quiz/:id/results`           | Bearer   | Final results by quiz ID                 |
| GET    | `/quiz/room/:roomCode/results`| Bearer   | Final results by room code               |

---

## Socket Events

### Client → Server

| Event           | Payload                                  | Description                      |
|-----------------|------------------------------------------|----------------------------------|
| `JOIN_QUIZ`     | `{ roomCode: string }`                   | Join a quiz room (auth via handshake) |
| `SUBMIT_ANSWER` | `{ questionId: string, selectedOption: number }` | Submit answer for current question |

### Server → Room (broadcast)

| Event                | Payload                                           | Description                          |
|----------------------|---------------------------------------------------|--------------------------------------|
| `QUIZ_START`         | `{ message }`                                     | Quiz is starting (countdown begins)  |
| `QUESTION_START`     | `{ questionId, text, options, timeLimit, points, questionNumber, totalQuestions, startTime }` | New question pushed |
| `QUESTION_END`       | `{ questionId, correctOption, leaderboard }`      | Time up — correct answer revealed    |
| `LEADERBOARD_UPDATE` | `{ leaderboard }`                                 | Sent after each answer submission    |
| `QUIZ_END`           | `{ finalLeaderboard }`                            | Quiz finished                        |
| `PARTICIPANT_JOINED` | `{ participant }`                                 | New student joined lobby             |
| `PARTICIPANT_REJOINED`| `{ participant }`                                | Disconnected student reconnected     |
| `PARTICIPANT_LEFT`   | `{ userId, username }`                            | Student disconnected                 |

### Server → Individual

| Event          | Payload                                        | Description                         |
|----------------|------------------------------------------------|-------------------------------------|
| `JOIN_SUCCESS` | `{ status, participants, leaderboard, myScore, currentQuestion?, timeRemaining?, isRejoin }` | Sent on join/rejoin |
| `ANSWER_RESULT`| `{ correct, pointsEarned, totalScore }`        | Private result for the answering student |
| `ERROR`        | `{ message }`                                  | Error notification                  |

---

## Quiz Lifecycle

```
Admin creates quiz (status: draft)
        │
        ▼
Admin opens lobby (status: waiting)
  → SessionManager.createSession() called
  → roomCode shared with students
        │
Students join via socket (JOIN_QUIZ)
  → Server calls session.addOrRejoinParticipant()
  → Server emits JOIN_SUCCESS to student
  → Server broadcasts PARTICIPANT_JOINED to room
        │
        ▼
Admin hits Start (POST /quiz/:id/start)
  → status: active in DB
  → SessionManager.startQuiz() called
  → QUIZ_START broadcast to room
  → 3s delay, then first question
        │
        ▼
For each question:
  ┌─────────────────────────────────────────┐
  │ Server emits QUESTION_START to room     │
  │ Server starts setTimeout(timeLimit)     │
  │                                         │
  │ Students submit answers (SUBMIT_ANSWER) │
  │  → ANSWER_RESULT to student             │
  │  → LEADERBOARD_UPDATE to room           │
  │                                         │
  │ Timer fires (or all answered)           │
  │  → QUESTION_END with correctOption      │
  │  → 4s reveal window                     │
  │  → Next question or QUIZ_END            │
  └─────────────────────────────────────────┘
        │
        ▼
QUIZ_END broadcast
  → Results persisted to MongoDB (Submission)
  → status: finished in DB
  → Clients redirect to results page
```

---

## Rejoin Flow

When a student's browser disconnects mid-quiz:

1. Socket `disconnect` fires → `session.markDisconnected(userId)` sets `connected: false`
2. `PARTICIPANT_LEFT` broadcast to room (others see them go offline)
3. Student refreshes / reconnects → new socket connects with same JWT
4. Client emits `JOIN_QUIZ` again
5. Server calls `session.addOrRejoinParticipant()` → finds existing entry, updates `socketId`
6. Server sends `JOIN_SUCCESS` with:
   - Current question (without correct answer)
   - `timeRemaining` computed from `Date.now() - questionStartTime`
   - Their accumulated score
7. Client reconstructs `questionStartTime` from `timeRemaining` → Timer syncs correctly
8. `PARTICIPANT_REJOINED` broadcast to room

The student's score and answer history are **never lost** — they live in the server-side `QuizSession` which survives socket disconnections.

---

## Scoring Formula

Points are awarded for **correct answers only**, with a speed bonus:

```
pointsEarned = round(question.points × (0.5 + 0.5 × remainingTime / timeLimit))
```

| Scenario                      | Score (100pt question, 30s) |
|-------------------------------|------------------------------|
| Answer in first second        | ~100 pts                     |
| Answer at 15s (halfway)       | 75 pts                       |
| Answer at 29s (last second)   | ~52 pts                      |
| Wrong or no answer            | 0 pts                        |

The 50% base ensures that a correct last-second answer still beats a wrong answer, while rewarding speed.

---

## Getting Started

### Prerequisites

- Node.js 18+
- MongoDB (local or Atlas)

### Installation

```bash
# 1. Clone the repo
git clone <repo-url>
cd Quiz-app

# 2. Install all dependencies
npm run install:all

# 3. Configure environment
cp server/.env.example server/.env
# Edit server/.env with your MongoDB URI and JWT secret

# 4. Start development servers (runs both concurrently)
npm install          # installs concurrently
npm run dev
```

The server starts on **port 5000** and the client on **port 5173**.

### Development URLs

- Client: http://localhost:5173
- Server API: http://localhost:5000/api
- Health check: http://localhost:5000/health

---

## Environment Variables

### `server/.env`

| Variable        | Default                              | Description                     |
|-----------------|--------------------------------------|---------------------------------|
| `PORT`          | `5000`                               | Express server port             |
| `MONGODB_URI`   | `mongodb://localhost:27017/quizapp`  | MongoDB connection string       |
| `JWT_SECRET`    | *(required)*                         | Secret for signing JWTs         |
| `JWT_EXPIRES_IN`| `7d`                                 | Token expiry                    |
| `CLIENT_URL`    | `http://localhost:5173`              | CORS allowed origin             |

### `client/.env` (optional)

| Variable           | Default                  | Description              |
|--------------------|--------------------------|--------------------------|
| `VITE_SERVER_URL`  | `http://localhost:5000`  | Socket.io server URL     |
