import React, { useState } from 'react';

/**
 * QuestionCard renders the question text, 4 option buttons, and answer feedback.
 *
 * Props:
 *  question      — { text, options, points }
 *  hasAnswered   — bool: locks buttons after submission
 *  correctOption — number|null: revealed by QUESTION_END event
 *  answerResult  — { correct, pointsEarned } | null
 *  onAnswer(idx) — callback when user clicks an option
 */
const QuestionCard = ({ question, hasAnswered, correctOption, answerResult, onAnswer }) => {
  const [selected, setSelected] = useState(null);

  // Reset selection when question changes
  React.useEffect(() => {
    setSelected(null);
  }, [question?.questionId]);

  const handleSelect = (idx) => {
    if (hasAnswered) return;
    setSelected(idx);
    onAnswer(idx);
  };

  const getOptionClass = (idx) => {
    let cls = 'option-btn';
    if (correctOption !== null) {
      // Reveal phase
      if (idx === correctOption) cls += ' option-correct';
      else if (idx === selected) cls += ' option-wrong';
      else cls += ' option-neutral';
    } else if (selected === idx) {
      cls += ' option-selected';
    }
    return cls;
  };

  return (
    <div className="question-card">
      <p className="question-points">{question.points} pts (+ speed bonus)</p>
      <h2 className="question-text">{question.text}</h2>

      <div className="options-list">
        {question.options.map((opt, idx) => (
          <button
            key={idx}
            className={getOptionClass(idx)}
            onClick={() => handleSelect(idx)}
            disabled={hasAnswered}
          >
            <span className="option-letter">{String.fromCharCode(65 + idx)}</span>
            <span className="option-text">{opt}</span>
          </button>
        ))}
      </div>

      {answerResult && (
        <div className={`answer-feedback ${answerResult.correct ? 'feedback-correct' : 'feedback-wrong'}`}>
          {answerResult.correct
            ? `Correct! +${answerResult.pointsEarned} points`
            : 'Wrong answer — no points this round'}
        </div>
      )}

      {!hasAnswered && !answerResult && (
        <p className="waiting-hint">Choose your answer before time runs out!</p>
      )}
    </div>
  );
};

export default QuestionCard;
