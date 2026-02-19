import React, { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api from '../api/axios';

const BLANK_QUESTION = () => ({
  text: '',
  options: ['', '', '', ''],
  correctOption: 0,
  timeLimit: 30,
  points: 100,
});

const CreateQuiz = () => {
  const navigate = useNavigate();
  const { id } = useParams(); // present when editing
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [questions, setQuestions] = useState([BLANK_QUESTION()]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Load existing quiz if editing
  useEffect(() => {
    if (!id) return;
    api.get(`/quiz/${id}`).then(({ data }) => {
      setTitle(data.quiz.title);
      setDescription(data.quiz.description);
      setQuestions(data.quiz.questions.map((q) => ({
        text: q.text,
        options: q.options,
        correctOption: q.correctOption ?? 0,
        timeLimit: q.timeLimit,
        points: q.points,
      })));
    }).catch(() => setError('Failed to load quiz'));
  }, [id]);

  const updateQuestion = (idx, field, value) => {
    setQuestions((prev) => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: value };
      return next;
    });
  };

  const updateOption = (qIdx, oIdx, value) => {
    setQuestions((prev) => {
      const next = [...prev];
      const opts = [...next[qIdx].options];
      opts[oIdx] = value;
      next[qIdx] = { ...next[qIdx], options: opts };
      return next;
    });
  };

  const addQuestion = () => setQuestions((prev) => [...prev, BLANK_QUESTION()]);

  const removeQuestion = (idx) =>
    setQuestions((prev) => prev.filter((_, i) => i !== idx));

  const validate = () => {
    if (!title.trim()) return 'Quiz title is required';
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.text.trim()) return `Question ${i + 1}: question text is required`;
      if (q.options.some((o) => !o.trim())) return `Question ${i + 1}: all 4 options are required`;
    }
    return null;
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const validationError = validate();
    if (validationError) return setError(validationError);

    setSaving(true);
    setError('');
    try {
      if (id) {
        await api.put(`/quiz/${id}`, { title, description, questions });
      } else {
        await api.post('/quiz', { title, description, questions });
      }
      navigate('/admin');
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save quiz');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="create-quiz-page">
      <header className="dashboard-header">
        <button className="btn btn-ghost" onClick={() => navigate('/admin')}>← Back</button>
        <h1>{id ? 'Edit Quiz' : 'New Quiz'}</h1>
        <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
          {saving ? 'Saving…' : 'Save Quiz'}
        </button>
      </header>

      <main className="create-quiz-main">
        {error && <div className="alert alert-error">{error}</div>}

        <div className="quiz-meta-form card">
          <div className="form-group">
            <label>Quiz Title</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. History Pop Quiz" required />
          </div>
          <div className="form-group">
            <label>Description (optional)</label>
            <textarea className="input" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Brief description…" />
          </div>
        </div>

        <h2 className="section-title">Questions</h2>

        {questions.map((q, qi) => (
          <div key={qi} className="question-editor card">
            <div className="question-editor-header">
              <span className="question-number">Q{qi + 1}</span>
              {questions.length > 1 && (
                <button className="btn btn-ghost btn-sm btn-danger" onClick={() => removeQuestion(qi)}>Remove</button>
              )}
            </div>

            <div className="form-group">
              <label>Question Text</label>
              <textarea
                className="input"
                value={q.text}
                onChange={(e) => updateQuestion(qi, 'text', e.target.value)}
                placeholder="Type your question here…"
                rows={2}
              />
            </div>

            <div className="options-grid">
              {q.options.map((opt, oi) => (
                <div key={oi} className={`option-row ${q.correctOption === oi ? 'option-correct' : ''}`}>
                  <input
                    type="radio"
                    name={`correct-${qi}`}
                    checked={q.correctOption === oi}
                    onChange={() => updateQuestion(qi, 'correctOption', oi)}
                    title="Mark as correct"
                  />
                  <input
                    className="input input-option"
                    value={opt}
                    onChange={(e) => updateOption(qi, oi, e.target.value)}
                    placeholder={`Option ${oi + 1}`}
                  />
                </div>
              ))}
            </div>
            <p className="hint">Select the radio button next to the correct answer.</p>

            <div className="question-settings">
              <div className="form-group form-group-inline">
                <label>Time Limit (s)</label>
                <input
                  className="input input-sm"
                  type="number"
                  min={5}
                  max={120}
                  value={q.timeLimit}
                  onChange={(e) => updateQuestion(qi, 'timeLimit', Number(e.target.value))}
                />
              </div>
              <div className="form-group form-group-inline">
                <label>Base Points</label>
                <input
                  className="input input-sm"
                  type="number"
                  min={10}
                  step={10}
                  value={q.points}
                  onChange={(e) => updateQuestion(qi, 'points', Number(e.target.value))}
                />
              </div>
            </div>
          </div>
        ))}

        <button className="btn btn-secondary btn-add-question" onClick={addQuestion}>
          + Add Question
        </button>
      </main>
    </div>
  );
};

export default CreateQuiz;
