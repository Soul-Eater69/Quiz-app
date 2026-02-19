/**
 * Socket event handlers
 *
 * Authentication: JWT is passed in socket.handshake.auth.token
 * The middleware verifies it before the connection is accepted.
 *
 * Events the client emits:
 *   JOIN_QUIZ   { roomCode }
 *   SUBMIT_ANSWER { questionId, selectedOption }
 *
 * Events the server emits to the room:
 *   QUIZ_START          { message }
 *   QUESTION_START      { questionId, text, options, timeLimit, points, questionNumber, totalQuestions, startTime }
 *   QUESTION_END        { questionId, correctOption, leaderboard }
 *   LEADERBOARD_UPDATE  { leaderboard }
 *   QUIZ_END            { finalLeaderboard }
 *   PARTICIPANT_JOINED  { participant }
 *   PARTICIPANT_LEFT    { userId, username }
 *
 * Events the server emits to an individual:
 *   JOIN_SUCCESS   { status, currentQuestion?, timeRemaining?, participants, leaderboard, myScore }
 *   ANSWER_RESULT  { correct, pointsEarned, totalScore }
 *   ERROR          { message }
 */

const { verifyToken } = require('../middleware/auth');
const User = require('../models/User');
const sessionManager = require('../services/SessionManager');

const registerSocketHandlers = (io) => {
  // ── Authentication middleware ──────────────────────────────────────────────
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('No token provided'));

      const payload = verifyToken(token);
      const user = await User.findById(payload.id);
      if (!user) return next(new Error('User not found'));

      socket.user = user;   // attach user to socket for later use
      next();
    } catch {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    const { user } = socket;
    console.log(`[socket] ${user.username} (${user.role}) connected — ${socket.id}`);

    // ── JOIN_QUIZ ────────────────────────────────────────────────────────────
    socket.on('JOIN_QUIZ', async ({ roomCode }) => {
      try {
        if (!roomCode) return socket.emit('ERROR', { message: 'roomCode required' });

        const session = sessionManager.getSession(roomCode.toUpperCase());
        if (!session) {
          return socket.emit('ERROR', { message: 'Quiz room not found' });
        }
        if (session.status === 'finished') {
          return socket.emit('ERROR', { message: 'This quiz has already finished' });
        }

        // Join the socket.io room
        socket.join(roomCode);
        socket.roomCode = roomCode;

        const { isRejoin, participant } = session.addOrRejoinParticipant({
          userId: user._id,
          username: user.username,
          socketId: socket.id,
        });

        // Build the JOIN_SUCCESS payload (safe for client)
        const payload = {
          status: session.status,
          participants: session.leaderboard(), // includes scores
          leaderboard: session.leaderboard(),
          myScore: participant.score,
        };

        if (session.status === 'active') {
          payload.currentQuestion = session.currentQuestionForClient();
          payload.timeRemaining = session.remainingTime();
        }

        socket.emit('JOIN_SUCCESS', { ...payload, isRejoin });

        // Notify others
        if (!isRejoin) {
          socket.to(roomCode).emit('PARTICIPANT_JOINED', {
            participant: participant.toPublic(),
          });
        } else {
          socket.to(roomCode).emit('PARTICIPANT_REJOINED', {
            participant: participant.toPublic(),
          });
        }

        console.log(`[socket] ${user.username} ${isRejoin ? 're-joined' : 'joined'} room ${roomCode}`);
      } catch (err) {
        console.error('[socket] JOIN_QUIZ error:', err);
        socket.emit('ERROR', { message: 'Failed to join quiz' });
      }
    });

    // ── SUBMIT_ANSWER ────────────────────────────────────────────────────────
    socket.on('SUBMIT_ANSWER', ({ questionId, selectedOption }) => {
      try {
        const roomCode = socket.roomCode;
        if (!roomCode) return socket.emit('ERROR', { message: 'Not in a quiz room' });

        const session = sessionManager.getSession(roomCode);
        if (!session) return socket.emit('ERROR', { message: 'Session not found' });

        if (session.status !== 'active') {
          return socket.emit('ERROR', { message: 'Quiz is not active' });
        }
        if (selectedOption === undefined || selectedOption === null) {
          return socket.emit('ERROR', { message: 'selectedOption required' });
        }

        const result = session.submitAnswer(user._id, { questionId, selectedOption });

        if (!result) return socket.emit('ERROR', { message: 'Invalid answer submission' });
        if (result.alreadyAnswered) {
          return socket.emit('ERROR', { message: 'Already answered this question' });
        }

        // Private result to the answering participant
        socket.emit('ANSWER_RESULT', {
          correct: result.correct,
          pointsEarned: result.pointsEarned,
          totalScore: result.totalScore,
        });

        // Broadcast updated leaderboard to the whole room
        io.to(roomCode).emit('LEADERBOARD_UPDATE', {
          leaderboard: session.leaderboard(),
        });
      } catch (err) {
        console.error('[socket] SUBMIT_ANSWER error:', err);
        socket.emit('ERROR', { message: 'Failed to submit answer' });
      }
    });

    // ── DISCONNECT ────────────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      const roomCode = socket.roomCode;
      if (roomCode) {
        const session = sessionManager.getSession(roomCode);
        if (session) {
          session.markDisconnected(user._id);
          socket.to(roomCode).emit('PARTICIPANT_LEFT', {
            userId: String(user._id),
            username: user.username,
          });
        }
      }
      console.log(`[socket] ${user.username} disconnected`);
    });
  });
};

module.exports = registerSocketHandlers;
