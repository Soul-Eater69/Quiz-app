import React from 'react';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { SocketProvider } from './contexts/SocketContext';
import { useAuth } from './contexts/AuthContext';

import Login from './pages/Login';
import Register from './pages/Register';
import AdminDashboard from './pages/AdminDashboard';
import CreateQuiz from './pages/CreateQuiz';
import QuizRoom from './pages/QuizRoom';
import Results from './pages/Results';

const PrivateRoute = ({ children }) => {
  const { user } = useAuth();
  return user ? children : <Navigate to="/login" replace />;
};

const AdminRoute = ({ children }) => {
  const { user, isAdmin } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!isAdmin) return <Navigate to="/join" replace />;
  return children;
};

const App = () => {
  const { user } = useAuth();

  return (
    // SocketProvider is inside App so it has access to AuthContext
    <SocketProvider>
      <Routes>
        {/* Public */}
        <Route path="/login" element={user ? <Navigate to={user.role === 'admin' ? '/admin' : '/join'} /> : <Login />} />
        <Route path="/register" element={user ? <Navigate to={user.role === 'admin' ? '/admin' : '/join'} /> : <Register />} />

        {/* Admin */}
        <Route path="/admin" element={<AdminRoute><AdminDashboard /></AdminRoute>} />
        <Route path="/admin/quiz/new" element={<AdminRoute><CreateQuiz /></AdminRoute>} />
        <Route path="/admin/quiz/:id/edit" element={<AdminRoute><CreateQuiz /></AdminRoute>} />

        {/* Student + Admin */}
        <Route path="/quiz/:roomCode" element={<PrivateRoute><QuizRoom /></PrivateRoute>} />
        <Route path="/quiz/:roomCode/results" element={<PrivateRoute><Results /></PrivateRoute>} />

        {/* Join page redirect */}
        <Route path="/join" element={<PrivateRoute><JoinPage /></PrivateRoute>} />

        <Route path="*" element={<Navigate to={user ? (user.role === 'admin' ? '/admin' : '/join') : '/login'} />} />
      </Routes>
    </SocketProvider>
  );
};

// Simple join page for students to enter a room code
const JoinPage = () => {
  const [code, setCode] = React.useState('');
  const nav = useNavigate();

  const handleJoin = (e) => {
    e.preventDefault();
    if (code.trim()) nav(`/quiz/${code.trim().toUpperCase()}`);
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1 className="brand">QuizLive</h1>
        <h2>Enter Room Code</h2>
        <form onSubmit={handleJoin}>
          <input
            className="input"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="e.g. ABC123"
            maxLength={8}
            required
          />
          <button className="btn btn-primary" type="submit">Join Quiz</button>
        </form>
      </div>
    </div>
  );
};

export default App;
