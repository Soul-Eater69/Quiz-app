import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSocket } from '../contexts/SocketContext';
import QuestionCard from '../components/QuestionCard';
import Leaderboard from '../components/Leaderboard';
import Timer from '../components/Timer';

/**
 * QuizRoom manages three phases via `roomStatus`:
 *  waiting  → lobby: show participants list, wait for admin to start
 *  active   → show current question + timer + leaderboard sidebar
 *  finished → redirect to results page
 *
 * Socket events consumed here:
 *  JOIN_SUCCESS, PARTICIPANT_JOINED, PARTICIPANT_REJOINED, PARTICIPANT_LEFT,
 *  QUIZ_START, QUESTION_START, QUESTION_END, LEADERBOARD_UPDATE,
 *  QUIZ_END, ANSWER_RESULT, ERROR
 */

const QuizRoom = () => {
  const { roomCode } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { socket } = useSocket();

  const [roomStatus, setRoomStatus] = useState('connecting'); // connecting | waiting | active | finished
  const [participants, setParticipants] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [currentQuestion, setCurrentQuestion] = useState(null);
  const [questionStartTime, setQuestionStartTime] = useState(null);
  const [answerResult, setAnswerResult] = useState(null); // { correct, pointsEarned, totalScore }
  const [hasAnswered, setHasAnswered] = useState(false);
  const [correctOption, setCorrectOption] = useState(null); // revealed on QUESTION_END
  const [myScore, setMyScore] = useState(0);
  const [error, setError] = useState('');

  // Ref to avoid stale closures in socket callbacks
  const roomCodeRef = useRef(roomCode);

  // ── Join the quiz room via socket ──────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;

    socket.emit('JOIN_QUIZ', { roomCode });

    const handlers = {
      JOIN_SUCCESS: (data) => {
        setRoomStatus(data.status === 'waiting' ? 'waiting' : data.status);
        setParticipants(data.participants || []);
        setLeaderboard(data.leaderboard || []);
        setMyScore(data.myScore || 0);

        // Rejoin mid-quiz: restore current question and remaining time
        if (data.status === 'active' && data.currentQuestion) {
          setCurrentQuestion(data.currentQuestion);
          // Reconstruct start time from server's remaining time
          const serverStartTime = Date.now() - (data.currentQuestion.timeLimit - data.timeRemaining) * 1000;
          setQuestionStartTime(serverStartTime);
          setHasAnswered(false);
          setAnswerResult(null);
          setCorrectOption(null);
        }
      },

      PARTICIPANT_JOINED: ({ participant }) => {
        setParticipants((prev) => {
          if (prev.find((p) => p.userId === participant.userId)) return prev;
          return [...prev, participant];
        });
      },

      PARTICIPANT_REJOINED: ({ participant }) => {
        setParticipants((prev) =>
          prev.map((p) => p.userId === participant.userId ? { ...p, connected: true } : p)
        );
      },

      PARTICIPANT_LEFT: ({ userId }) => {
        setParticipants((prev) =>
          prev.map((p) => p.userId === userId ? { ...p, connected: false } : p)
        );
      },

      QUIZ_START: () => {
        setRoomStatus('active');
      },

      QUESTION_START: (question) => {
        setCurrentQuestion(question);
        setQuestionStartTime(question.startTime);
        setHasAnswered(false);
        setAnswerResult(null);
        setCorrectOption(null);
      },

      QUESTION_END: ({ correctOption: correct, leaderboard: lb }) => {
        setCorrectOption(correct);
        setLeaderboard(lb);
      },

      LEADERBOARD_UPDATE: ({ leaderboard: lb }) => {
        setLeaderboard(lb);
      },

      ANSWER_RESULT: (result) => {
        setAnswerResult(result);
        setMyScore(result.totalScore);
        setHasAnswered(true);
      },

      QUIZ_END: ({ finalLeaderboard }) => {
        setLeaderboard(finalLeaderboard);
        setRoomStatus('finished');
        setTimeout(() => navigate(`/quiz/${roomCode}/results`, { state: { finalLeaderboard } }), 3000);
      },

      ERROR: ({ message }) => {
        setError(message);
        setTimeout(() => setError(''), 4000);
      },
    };

    Object.entries(handlers).forEach(([event, handler]) => socket.on(event, handler));

    return () => {
      Object.keys(handlers).forEach((event) => socket.off(event));
    };
  }, [socket, roomCode, navigate]);

  const submitAnswer = useCallback((selectedOption) => {
    if (!socket || hasAnswered || !currentQuestion) return;
    socket.emit('SUBMIT_ANSWER', {
      questionId: currentQuestion.questionId,
      selectedOption,
    });
  }, [socket, hasAnswered, currentQuestion]);

  // ── Render ─────────────────────────────────────────────────────────────────

  if (roomStatus === 'connecting') {
    return <div className="full-center"><div className="spinner" /><p>Connecting to room {roomCode}…</p></div>;
  }

  if (roomStatus === 'finished') {
    return (
      <div className="full-center">
        <h2>Quiz finished!</h2>
        <p>Redirecting to results…</p>
      </div>
    );
  }

  return (
    <div className="quiz-room">
      {/* Top bar */}
      <header className="quiz-room-header">
        <div className="room-info">
          <span className="brand">QuizLive</span>
          <span className="room-pill">Room: {roomCode}</span>
        </div>
        <div className="my-score">
          Score: <strong>{myScore}</strong>
        </div>
        {error && <div className="alert alert-error alert-inline">{error}</div>}
      </header>

      {roomStatus === 'waiting' && (
        <div className="lobby">
          <div className="lobby-card">
            <h2>Waiting for the quiz to start…</h2>
            <p className="room-code-display">Room Code: <strong>{roomCode}</strong></p>
            <div className="participant-list">
              <h3>Participants ({participants.length})</h3>
              {participants.map((p) => (
                <div key={p.userId} className={`participant-chip ${!p.connected ? 'disconnected' : ''}`}>
                  {p.username}
                  {p.userId === String(user._id) && <span className="you-badge">you</span>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {roomStatus === 'active' && currentQuestion && (
        <div className="quiz-active">
          <div className="question-area">
            <div className="question-meta">
              <span>Question {currentQuestion.questionNumber} / {currentQuestion.totalQuestions}</span>
              <Timer
                startTime={questionStartTime}
                timeLimit={currentQuestion.timeLimit}
                onExpire={() => {}} // server drives expiry; client just shows countdown
              />
            </div>

            <QuestionCard
              question={currentQuestion}
              hasAnswered={hasAnswered}
              correctOption={correctOption}
              answerResult={answerResult}
              onAnswer={submitAnswer}
            />
          </div>

          <aside className="leaderboard-panel">
            <Leaderboard entries={leaderboard} currentUserId={String(user._id)} />
          </aside>
        </div>
      )}
    </div>
  );
};

export default QuizRoom;
